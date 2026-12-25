// The setup script updates this pin whenever the development keys are rebuilt.
export const VERIFICATION_KEY_SHA256 = 'eb0de52628a48c441f62da5375fd9edfe084f81f118d11ca46eff1ef6f9f676c';
export const CIRCUIT_ID = 'distance-threshold-v1-dev';
export const PROOF_SCHEMA = 'zkstrava-proof/v2';
export const MAX_THRESHOLD_METERS = 1_000_000;
export const MAX_DISTANCE_METERS = 4_294_967_295;

// Resolve within the current release, including Swarm /bzz/<reference>/ paths.
const ASSET_BASE = './zk/';
const FIELD_MODULUS = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const BASE_FIELD_MODULUS = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;
let verificationKeyPromise;

function hasExactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key));
}

function canonicalField(value, modulus = FIELD_MODULUS) {
  return typeof value === 'string' && /^(0|[1-9][0-9]{0,76})$/.test(value)
    && BigInt(value) < modulus;
}

function validateThreshold(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= MAX_THRESHOLD_METERS;
}

function canonicalRecipient(value) {
  return typeof value === 'string' && /^0x[0-9a-f]{40}$/.test(value) && BigInt(value) !== 0n;
}

function validateChainId(value) {
  // The circuit accepts uint64; this browser API deliberately uses only exactly
  // representable JavaScript numbers, which are a strict subset of that range.
  return Number.isSafeInteger(value) && value > 0;
}

function validatePoint(point, length) {
  return Array.isArray(point) && point.length === length
    && point.every((value) => canonicalField(value, BASE_FIELD_MODULUS));
}

function validProof(proof) {
  return hasExactKeys(proof, ['pi_a', 'pi_b', 'pi_c', 'protocol', 'curve'])
    && proof.protocol === 'groth16' && proof.curve === 'bn128'
    && validatePoint(proof.pi_a, 3) && proof.pi_a[2] === '1'
    && validatePoint(proof.pi_c, 3) && proof.pi_c[2] === '1'
    && Array.isArray(proof.pi_b) && proof.pi_b.length === 3
    && proof.pi_b.every((row) => validatePoint(row, 2))
    && proof.pi_b[2][0] === '1' && proof.pi_b[2][1] === '0';
}

function validBundle(bundle) {
  return hasExactKeys(bundle, ['schema', 'protocol', 'circuitId', 'commitment', 'thresholdMeters', 'recipient', 'chainId', 'publicSignals', 'proof'])
    && bundle.schema === PROOF_SCHEMA && bundle.protocol === 'groth16'
    && bundle.circuitId === CIRCUIT_ID && validateThreshold(bundle.thresholdMeters)
    && canonicalRecipient(bundle.recipient) && validateChainId(bundle.chainId)
    && canonicalField(bundle.commitment)
    && Array.isArray(bundle.publicSignals) && bundle.publicSignals.length === 4
    && bundle.publicSignals.every((value) => canonicalField(value))
    && bundle.publicSignals[0] === bundle.commitment
    && bundle.publicSignals[1] === String(bundle.thresholdMeters)
    && bundle.publicSignals[2] === BigInt(bundle.recipient).toString()
    && bundle.publicSignals[3] === String(bundle.chainId)
    && validProof(bundle.proof);
}

function snarkRuntime() {
  const runtime = globalThis.snarkjs;
  if (!runtime?.groth16?.fullProve || !runtime?.groth16?.verify) {
    throw new Error('The local zero-knowledge engine has not loaded. Refresh and try again.');
  }
  return runtime;
}

function randomSalt() {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('Secure browser randomness is unavailable. Open the app on localhost or HTTPS.');
  }
  // Rejection sampling gives a uniform nonzero scalar, with no modulo bias.
  for (;;) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const value = BigInt(`0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`);
    if (value > 0n && value < FIELD_MODULUS) return value.toString();
  }
}

async function pinnedVerificationKey() {
  if (!verificationKeyPromise) {
    verificationKeyPromise = (async () => {
      if (!/^[0-9a-f]{64}$/.test(VERIFICATION_KEY_SHA256)) {
        throw new Error('Development proof keys are missing. Run the local ZK setup first.');
      }
      const response = await fetch(`${ASSET_BASE}${CIRCUIT_ID}.vkey.json`, { cache: 'no-store' });
      if (!response.ok) throw new Error('The local verification key could not be loaded.');
      const bytes = await response.arrayBuffer();
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (hash !== VERIFICATION_KEY_SHA256) throw new Error('The local verification key does not match this app version.');
      const key = JSON.parse(new TextDecoder().decode(bytes));
      if (key.protocol !== 'groth16' || key.curve !== 'bn128' || key.nPublic !== 4) {
        throw new Error('The local verification key has an unexpected circuit format.');
      }
      return key;
    })().catch((error) => {
      verificationKeyPromise = undefined;
      throw error;
    });
  }
  return verificationKeyPromise;
}

/** Prove a private distance clears a threshold for a public recipient and chain. */
export async function generateProof(distanceMeters, thresholdMeters, recipient, chainId) {
  if (!Number.isSafeInteger(distanceMeters) || distanceMeters < 0 || distanceMeters > MAX_DISTANCE_METERS) {
    throw new RangeError('Distance must be a whole number of meters between 0 and 4,294,967,295.');
  }
  if (!validateThreshold(thresholdMeters)) {
    throw new RangeError('Choose a whole-meter threshold between 1 and 1,000,000.');
  }
  if (distanceMeters < thresholdMeters) throw new RangeError('This activity does not reach the selected distance threshold.');
  if (typeof recipient !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(recipient) || BigInt(recipient) === 0n) {
    throw new RangeError('Recipient must be a nonzero Ethereum wallet address.');
  }
  if (!validateChainId(chainId)) throw new RangeError('Chain ID must be a positive safe integer.');
  const normalizedRecipient = recipient.toLowerCase();

  const runtime = snarkRuntime();
  // Load and authenticate our verifier before doing potentially costly proving.
  await pinnedVerificationKey();
  const { proof, publicSignals } = await runtime.groth16.fullProve(
    {
      distanceMeters: String(distanceMeters), thresholdMeters: String(thresholdMeters), salt: randomSalt(),
      recipient: BigInt(normalizedRecipient).toString(), chainId: String(chainId),
    },
    `${ASSET_BASE}${CIRCUIT_ID}.wasm`,
    `${ASSET_BASE}${CIRCUIT_ID}.zkey`,
  );
  const bundle = {
    schema: PROOF_SCHEMA,
    protocol: 'groth16',
    circuitId: CIRCUIT_ID,
    commitment: publicSignals[0],
    thresholdMeters,
    recipient: normalizedRecipient,
    chainId,
    publicSignals,
    proof,
  };
  if (!validBundle(bundle) || !(await verifyProof(bundle))) {
    throw new Error('The generated proof did not pass local verification.');
  }
  return bundle;
}

/** Return false for malformed, mismatched, or invalid proofs. Key-loading errors throw. */
export async function verifyProof(bundle) {
  try {
    if (!validBundle(bundle)) return false;
  } catch {
    return false;
  }
  const runtime = snarkRuntime();
  const verificationKey = await pinnedVerificationKey();
  try {
    return (await runtime.groth16.verify(verificationKey, bundle.publicSignals, bundle.proof)) === true;
  } catch {
    return false;
  }
}
