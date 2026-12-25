import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBn128 } from 'ffjavascript';
import { powersOfTau, zKey } from 'snarkjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const circuitId = 'distance-threshold-v1-dev';
const source = path.join(root, 'circuits', `${circuitId}.circom`);
const output = path.join(root, 'public', 'zk');
const workRoot = path.join(root, 'work');
await mkdir(workRoot, { recursive: true });
const work = await mkdtemp(path.join(workRoot, 'zk-setup-'));
let curve;
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

console.log('Creating development-only Groth16 parameters. This is a single-operator setup, not a production ceremony.');
try {
  const compiler = process.env.CIRCOM_BIN || 'circom';
  const compilerVersion = execFileSync(compiler, ['--version'], { encoding: 'utf8' }).trim();
  execFileSync(compiler, [source, '--r1cs', '--wasm', '--O2', '-l', path.join(root, 'node_modules'), '-o', work], { stdio: 'inherit' });
  const r1cs = path.join(work, `${circuitId}.r1cs`);
  const initialTau = path.join(work, 'initial.ptau');
  const contributedTau = path.join(work, 'contributed.ptau');
  const finalTau = path.join(work, 'phase2.ptau');
  const initialKey = path.join(work, 'initial.zkey');
  const finalKey = path.join(work, `${circuitId}.zkey`);

  curve = await buildBn128();
  console.log('Generating powers of tau (2^12) and applying fresh private entropy…');
  await powersOfTau.newAccumulator(curve, 12, initialTau);
  // Entropy remains in memory: no command-line argument, environment variable,
  // output, or published file contains the contribution secret.
  await powersOfTau.contribute(initialTau, contributedTau, 'zkStrava v1 development phase 1', randomBytes(64).toString('hex'));
  if (!(await powersOfTau.verify(contributedTau))) throw new Error('Powers of tau verification failed.');
  await powersOfTau.preparePhase2(contributedTau, finalTau);

  console.log('Generating the circuit key and applying a separate fresh contribution…');
  await zKey.newZKey(r1cs, finalTau, initialKey);
  await zKey.contribute(initialKey, finalKey, 'zkStrava v1 development phase 2', randomBytes(64).toString('hex'));
  if (!(await zKey.verifyFromR1cs(r1cs, finalTau, finalKey))) throw new Error('Circuit key verification failed.');
  const key = await zKey.exportVerificationKey(finalKey);
  const verificationBytes = Buffer.from(`${JSON.stringify(key, null, 2)}\n`);
  const wasmSource = path.join(work, `${circuitId}_js`, `${circuitId}.wasm`);
  const wasmBytes = await readFile(wasmSource);
  const keyBytes = await readFile(finalKey);
  const keyHash = digest(verificationBytes);
  const verifierTemplate = await readFile(path.join(root, 'node_modules', 'snarkjs', 'templates', 'verifier_groth16.sol.ejs'), 'utf8');
  const verifierSource = await zKey.exportSolidityVerifier(finalKey, { groth16: verifierTemplate });
  const manifest = {
    circuitId,
    protocol: 'groth16',
    curve: 'bn128',
    publicSignals: ['commitment', 'thresholdMeters', 'recipient', 'chainId'],
    setup: 'development-single-operator',
    warning: 'UNSAFE FOR PRODUCTION: unaudited circuit and single-operator trusted setup. Does not authenticate Garmin data.',
    powersOfTau: 12,
    compiler: compilerVersion,
    snarkjs: '0.7.6',
    sourceSha256: digest(await readFile(source)),
    verifierSha256: digest(verifierSource),
    files: {
      [`${circuitId}.wasm`]: digest(wasmBytes),
      [`${circuitId}.zkey`]: digest(keyBytes),
      [`${circuitId}.vkey.json`]: keyHash,
    },
  };
  await mkdir(output, { recursive: true });
  await copyFile(wasmSource, path.join(output, `${circuitId}.wasm`));
  await copyFile(finalKey, path.join(output, `${circuitId}.zkey`));
  await writeFile(path.join(output, `${circuitId}.vkey.json`), verificationBytes);
  await writeFile(path.join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  // Preserve the upstream snarkjs template and its GPL-3.0 license verbatim.
  await writeFile(path.join(root, 'contracts', 'DistanceVerifier.sol'), verifierSource);
  const proofModule = path.join(root, 'src', 'proof.js');
  const currentModule = await readFile(proofModule, 'utf8');
  const updatedModule = currentModule.replace(
    /export const VERIFICATION_KEY_SHA256 = '[^']*';/,
    `export const VERIFICATION_KEY_SHA256 = '${keyHash}';`,
  );
  if (currentModule === updatedModule && !currentModule.includes(keyHash)) throw new Error('Could not update the verification key pin.');
  await writeFile(proofModule, updatedModule);
  console.log(`Development assets ready in public/zk. Verifier pin: ${keyHash}`);
  console.log('Rebuild the app after regenerating keys. Existing proofs use the old key and will stop verifying.');
} finally {
  if (curve) await curve.terminate();
  // Do not publish initial keys, private setup entropy, or setup intermediates.
  await rm(work, { recursive: true, force: true });
}
