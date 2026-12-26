// A local signature proves control of a one-use key and certificate integrity.
// It does not authenticate Garmin, the imported activity, or the claimed run.
export const CERTIFICATE_SCHEMA = 'zkstrava-self-attestation/v1';
export const MAX_THRESHOLD_METERS = 1_000_000;
export const MAX_CERTIFICATE_BYTES = 4096;

const encoder = new TextEncoder();
const CERTIFICATE_FIELDS = ['schema', 'type', 'thresholdMeters', 'id', 'publicKey', 'signature'];
const PUBLIC_KEY_FIELDS = ['kty', 'crv', 'x', 'y'];

function hasExactFields(value, fields) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value))
    && Reflect.ownKeys(value).length === fields.length
    && fields.every((field) => Object.hasOwn(value, field)
      && Object.getOwnPropertyDescriptor(value, field)?.get === undefined);
}

function encodeBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(value, bytesLength) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)
    || value.length !== Math.ceil(bytesLength * 8 / 6)) return null;
  try {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return bytes.length === bytesLength && encodeBase64Url(bytes) === value ? bytes : null;
  } catch {
    return null;
  }
}

function validThreshold(value) {
  return Number.isSafeInteger(value) && value >= 1 && value <= MAX_THRESHOLD_METERS;
}

function hasValidSchema(certificate) {
  return hasExactFields(certificate, CERTIFICATE_FIELDS)
    && certificate.schema === CERTIFICATE_SCHEMA
    && certificate.type === 'self-attested'
    && validThreshold(certificate.thresholdMeters)
    && typeof certificate.id === 'string' && certificate.id.length === 32 && /^[0-9a-f]{32}$/.test(certificate.id)
    && hasExactFields(certificate.publicKey, PUBLIC_KEY_FIELDS)
    && certificate.publicKey.kty === 'EC' && certificate.publicKey.crv === 'P-256'
    && decodeBase64Url(certificate.publicKey.x, 32) !== null
    && decodeBase64Url(certificate.publicKey.y, 32) !== null
    && decodeBase64Url(certificate.signature, 64) !== null;
}

// Fixed ordering makes the signed statement independent of JSON property order.
function canonicalStatement(certificate) {
  return JSON.stringify({
    schema: certificate.schema,
    type: certificate.type,
    thresholdMeters: certificate.thresholdMeters,
    id: certificate.id,
    publicKey: {
      kty: certificate.publicKey.kty,
      crv: certificate.publicKey.crv,
      x: certificate.publicKey.x,
      y: certificate.publicKey.y,
    },
  });
}

function secureCrypto() {
  if (!globalThis.crypto?.subtle || !globalThis.crypto?.getRandomValues) {
    throw new Error('Secure local cryptography requires localhost or HTTPS.');
  }
  return globalThis.crypto;
}

/**
 * Create a minimal, self-attested distance-goal certificate, with no activity data.
 * The calling local app checks the imported distance first. Anyone can create
 * this same statement; a valid signature is not evidence that a run happened.
 * Each certificate uses a new key that is not retained or exported privately.
 */
export async function createCertificate(thresholdMeters) {
  if (!validThreshold(thresholdMeters)) {
    throw new RangeError('Choose a whole-meter goal between 1 and 1,000,000.');
  }
  const crypto = secureCrypto();
  const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const exported = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const certificate = {
    schema: CERTIFICATE_SCHEMA,
    type: 'self-attested',
    thresholdMeters,
    id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join(''),
    publicKey: { kty: 'EC', crv: 'P-256', x: exported.x, y: exported.y },
    signature: '',
  };
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, keyPair.privateKey, encoder.encode(canonicalStatement(certificate)),
  );
  certificate.signature = encodeBase64Url(new Uint8Array(signature));
  return certificate;
}

/** Validate the strict public envelope and its signature; never attest a run. */
export async function verifyCertificate(certificate) {
  try {
    if (!hasValidSchema(certificate)) return false;
    const statement = encoder.encode(canonicalStatement(certificate));
    if (statement.byteLength > MAX_CERTIFICATE_BYTES) return false;
    // Snapshot all inputs before awaiting, so subsequent caller mutations cannot
    // change the key or statement during verification.
    const publicKey = { ...certificate.publicKey, ext: true };
    const signature = decodeBase64Url(certificate.signature, 64);
    const key = await secureCrypto().subtle.importKey('jwk', publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return (await secureCrypto().subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, statement)) === true;
  } catch {
    return false;
  }
}

/** Display only after verifyCertificate succeeds. No activity data is accepted. */
export function achievementForDisplay(certificate) {
  if (!hasValidSchema(certificate)) throw new TypeError('Unsupported self-attested certificate.');
  return {
    thresholdMeters: certificate.thresholdMeters,
    id: certificate.id,
    label: `${certificate.thresholdMeters / 1000} km goal`,
    attestation: 'Self-attested',
  };
}
