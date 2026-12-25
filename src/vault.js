// Local password encryption only: this module performs no storage or requests.
export const VAULT_SCHEMA = 'zkstrava-encrypted-activity/v1';
export const MAX_ACTIVITY_BYTES = 20 * 1024 * 1024;
export const MAX_FILENAME_BYTES = 1024;
export const PBKDF2_ITERATIONS = 600_000;
export const MIN_PASSPHRASE_LENGTH = 12;
// The ciphertext contains a small binary header, optional encrypted UTF-8 name,
// activity bytes, and a 16-byte AES-GCM authentication tag.
const HEADER_BYTES = 4;
const MAX_CIPHERTEXT_BYTES = HEADER_BYTES + MAX_FILENAME_BYTES + MAX_ACTIVITY_BYTES + 16;
export const MAX_VAULT_JSON_BYTES = Math.ceil(MAX_CIPHERTEXT_BYTES / 3) * 4 + 1024;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const VAULT_FIELDS = ['schema', 'cipher', 'kdf', 'iterations', 'salt', 'iv', 'ciphertext'];
const additionalData = encoder.encode(`${VAULT_SCHEMA}|AES-256-GCM|PBKDF2-SHA-256|${PBKDF2_ITERATIONS}`);

function secureCrypto() {
  if (!globalThis.crypto?.subtle || !globalThis.crypto?.getRandomValues) {
    throw new Error('Secure local encryption requires localhost or HTTPS.');
  }
  return globalThis.crypto;
}

function hasExactFields(value, fields) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value))
    && Reflect.ownKeys(value).length === fields.length
    && fields.every((field) => Object.hasOwn(value, field)
      && Object.getOwnPropertyDescriptor(value, field)?.get === undefined);
}

function encodeBase64(bytes) {
  // Chunking avoids an argument-spread limit on large activity files.
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)));
  }
  return btoa(chunks.join(''));
}

function decodeBase64(value, minBytes, maxBytes) {
  if (typeof value !== 'string' || value.length > Math.ceil(maxBytes / 3) * 4
    || value.length < Math.ceil(minBytes / 3) * 4 || value.length % 4 !== 0
    || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new TypeError('Invalid encrypted activity encoding.');
  }
  const bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  if (bytes.length < minBytes || bytes.length > maxBytes || encodeBase64(bytes) !== value) {
    throw new TypeError('Invalid encrypted activity encoding.');
  }
  return bytes;
}

async function passwordKey(passphrase, salt, usage) {
  if (typeof passphrase !== 'string') throw new TypeError('Enter a passphrase.');
  const crypto = secureCrypto();
  const encodedPassword = encoder.encode(passphrase);
  try {
    const keyMaterial = await crypto.subtle.importKey('raw', encodedPassword, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
      keyMaterial, { name: 'AES-GCM', length: 256 }, false, [usage],
    );
  } finally {
    encodedPassword.fill(0);
  }
}

/** Encrypt bytes and the optional filename locally. The passphrase is not kept. */
export async function encryptActivity(fileBytes, passphrase, originalName = '') {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new RangeError('Use a passphrase with at least 12 characters.');
  }
  if (!(fileBytes instanceof ArrayBuffer) && !(fileBytes instanceof Uint8Array)) {
    throw new TypeError('Activity data must be an ArrayBuffer or Uint8Array.');
  }
  const bytes = fileBytes instanceof Uint8Array ? fileBytes : new Uint8Array(fileBytes);
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_ACTIVITY_BYTES) {
    throw new RangeError('Choose an activity between 1 byte and 20 MiB.');
  }
  if (typeof originalName !== 'string') throw new TypeError('The optional filename must be text.');
  const nameBytes = encoder.encode(originalName);
  if (nameBytes.byteLength > MAX_FILENAME_BYTES) throw new RangeError('The filename is too long.');
  const crypto = secureCrypto();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = new Uint8Array(HEADER_BYTES + nameBytes.byteLength + bytes.byteLength);
  new DataView(payload.buffer).setUint32(0, nameBytes.byteLength, false);
  payload.set(nameBytes, HEADER_BYTES);
  payload.set(bytes, HEADER_BYTES + nameBytes.byteLength);
  try {
    const key = await passwordKey(passphrase, salt, 'encrypt');
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData, tagLength: 128 }, key, payload);
    return {
      schema: VAULT_SCHEMA,
      cipher: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA-256',
      iterations: PBKDF2_ITERATIONS,
      salt: encodeBase64(salt),
      iv: encodeBase64(iv),
      ciphertext: encodeBase64(new Uint8Array(ciphertext)),
    };
  } finally {
    payload.fill(0);
    nameBytes.fill(0);
  }
}

/** Decrypt a strict archive; incorrect passwords and modified data both fail. */
export async function decryptActivity(envelope, passphrase) {
  if (!hasExactFields(envelope, VAULT_FIELDS)
    || envelope.schema !== VAULT_SCHEMA || envelope.cipher !== 'AES-256-GCM'
    || envelope.kdf !== 'PBKDF2-SHA-256' || envelope.iterations !== PBKDF2_ITERATIONS) {
    throw new TypeError('Unsupported encrypted activity format.');
  }
  // Enforce fixed KDF cost and all size bounds before deriving a key.
  const salt = decodeBase64(envelope.salt, 16, 16);
  const iv = decodeBase64(envelope.iv, 12, 12);
  const ciphertext = decodeBase64(envelope.ciphertext, HEADER_BYTES + 1 + 16, MAX_CIPHERTEXT_BYTES);
  const key = await passwordKey(passphrase, salt, 'decrypt');
  let plaintext;
  try {
    plaintext = new Uint8Array(await secureCrypto().subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData, tagLength: 128 }, key, ciphertext,
    ));
  } catch {
    throw new Error('Unable to decrypt: the passphrase is incorrect or the archive was modified.');
  }
  try {
    const nameLength = new DataView(plaintext.buffer, plaintext.byteOffset, plaintext.byteLength).getUint32(0, false);
    const activityLength = plaintext.byteLength - HEADER_BYTES - nameLength;
    if (nameLength > MAX_FILENAME_BYTES || activityLength < 1 || activityLength > MAX_ACTIVITY_BYTES) {
      throw new TypeError('Invalid encrypted activity payload.');
    }
    const name = decoder.decode(plaintext.subarray(HEADER_BYTES, HEADER_BYTES + nameLength));
    const bytes = plaintext.slice(HEADER_BYTES + nameLength);
    return { bytes, name };
  } finally {
    plaintext.fill(0);
  }
}

// Preferred mode: a full-entropy, independently generated recovery key.
// No password guessing surface. Keep this key separate from the archive.
export const KEY_VAULT_SCHEMA = 'zkstrava-encrypted-activity/v2';
export const PADDING_BLOCK_BYTES = 65536;
export const MAX_KEY_VAULT_JSON_BYTES = Math.ceil((MAX_ACTIVITY_BYTES + MAX_FILENAME_BYTES + PADDING_BLOCK_BYTES + 24) / 3) * 4 + 1024;
const keyFields = ['schema', 'cipher', 'padding', 'iv', 'ciphertext'];
const keyAAD = encoder.encode(`${KEY_VAULT_SCHEMA}|AES-256-GCM|pad64k`);
function recoveryKeyBytes(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw new TypeError('Enter the complete 43-character recovery key.');
  const bytes = decodeBase64(value.replace(/-/g, '+').replace(/_/g, '/') + '=', 32, 32);
  if (encodeBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== value) throw new TypeError('Invalid recovery key.');
  return bytes;
}
export function generateRecoveryKey() {
  return encodeBase64(secureCrypto().getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function importRecoveryKey(value, usage) {
  const bytes = recoveryKeyBytes(value);
  try { return await secureCrypto().subtle.importKey('raw', bytes, {name:'AES-GCM'}, false, [usage]); }
  finally { bytes.fill(0); }
}
export async function encryptActivityWithKey(fileBytes, recoveryKey, originalName = '') {
  if (!(fileBytes instanceof Uint8Array) && !(fileBytes instanceof ArrayBuffer)) throw new TypeError('Activity data must be an ArrayBuffer or Uint8Array.');
  const bytes = fileBytes instanceof Uint8Array ? fileBytes : new Uint8Array(fileBytes);
  if (!bytes.byteLength || bytes.byteLength > MAX_ACTIVITY_BYTES) throw new RangeError('Choose an activity between 1 byte and 20 MiB.');
  if (typeof originalName !== 'string') throw new TypeError('Filename must be text.');
  const name = encoder.encode(originalName);
  if (name.byteLength > MAX_FILENAME_BYTES) throw new RangeError('Filename is too long.');
  const key = await importRecoveryKey(recoveryKey, 'encrypt');
  const length = Math.ceil((8 + name.byteLength + bytes.byteLength) / PADDING_BLOCK_BYTES) * PADDING_BLOCK_BYTES;
  const payload = new Uint8Array(length);
  // Zero padding is encrypted with a fresh nonce, so it does not expose structure.
  const view = new DataView(payload.buffer);
  view.setUint32(0, name.byteLength, false);
  view.setUint32(4, bytes.byteLength, false);
  payload.set(name, 8); payload.set(bytes, 8 + name.byteLength);
  const iv = secureCrypto().getRandomValues(new Uint8Array(12));
  try {
    const encrypted = await secureCrypto().subtle.encrypt({name:'AES-GCM',iv,additionalData:keyAAD,tagLength:128}, key, payload);
    return {schema:KEY_VAULT_SCHEMA,cipher:'AES-256-GCM',padding:'pad64k',iv:encodeBase64(iv),ciphertext:encodeBase64(new Uint8Array(encrypted))};
  } finally { payload.fill(0); name.fill(0); }
}
export async function decryptActivityWithKey(envelope, recoveryKey) {
  if (!hasExactFields(envelope,keyFields) || envelope.schema!==KEY_VAULT_SCHEMA || envelope.cipher!=='AES-256-GCM' || envelope.padding!=='pad64k') throw new TypeError('Unsupported encrypted activity format.');
  const iv=decodeBase64(envelope.iv,12,12);
  const ciphertext=decodeBase64(envelope.ciphertext,PADDING_BLOCK_BYTES+16,Math.ceil((8+MAX_FILENAME_BYTES+MAX_ACTIVITY_BYTES)/PADDING_BLOCK_BYTES)*PADDING_BLOCK_BYTES+16);
  if ((ciphertext.length-16)%PADDING_BLOCK_BYTES!==0) throw new TypeError('Invalid encrypted activity length.');
  const key=await importRecoveryKey(recoveryKey,'decrypt');
  let plaintext;
  try { plaintext=new Uint8Array(await secureCrypto().subtle.decrypt({name:'AES-GCM',iv,additionalData:keyAAD,tagLength:128},key,ciphertext)); }
  catch { throw new Error('Unable to decrypt: the key is incorrect or the archive was modified.'); }
  try {
    const view=new DataView(plaintext.buffer,plaintext.byteOffset,plaintext.byteLength);
    const nameLength=view.getUint32(0,false), dataLength=view.getUint32(4,false);
    if(nameLength>MAX_FILENAME_BYTES || dataLength<1 || dataLength>MAX_ACTIVITY_BYTES || 8+nameLength+dataLength>plaintext.length) throw new TypeError('Invalid encrypted payload.');
    const name=decoder.decode(plaintext.subarray(8,8+nameLength));
    const bytes=plaintext.slice(8+nameLength,8+nameLength+dataLength);
    return {bytes,name};
  } finally { plaintext.fill(0); }
}
