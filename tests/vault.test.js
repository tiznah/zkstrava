import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VAULT_SCHEMA, MAX_ACTIVITY_BYTES, MAX_FILENAME_BYTES, MAX_VAULT_JSON_BYTES,
  MIN_PASSPHRASE_LENGTH, PBKDF2_ITERATIONS, encryptActivity, decryptActivity,
} from '../src/vault.js';

const passphrase = 'a long private passphrase';
const originalName = 'private-home-route-2026-01-01.fit';
const activity = new TextEncoder().encode('<gpx><trkpt lat="12.345678" lon="45.678912">SYNTHETIC PRIVATE ROUTE</trkpt></gpx>');
const copy = (value) => JSON.parse(JSON.stringify(value));

test('local encrypted archives round trip data and encrypt the original filename', async () => {
  const envelope = await encryptActivity(activity, passphrase, originalName);
  assert.deepEqual(Object.keys(envelope), ['schema', 'cipher', 'kdf', 'iterations', 'salt', 'iv', 'ciphertext']);
  assert.equal(envelope.schema, VAULT_SCHEMA);
  assert.equal(envelope.cipher, 'AES-256-GCM');
  assert.equal(envelope.kdf, 'PBKDF2-SHA-256');
  assert.equal(envelope.iterations, 600000);
  assert.equal(PBKDF2_ITERATIONS, 600000);
  assert.equal(Buffer.from(envelope.salt, 'base64').byteLength, 16);
  assert.equal(Buffer.from(envelope.iv, 'base64').byteLength, 12);
  assert.ok(Buffer.byteLength(JSON.stringify(envelope)) < MAX_VAULT_JSON_BYTES);
  const serialized = JSON.stringify(envelope);
  for (const privateText of [originalName, passphrase, '12.345678', '45.678912', 'SYNTHETIC PRIVATE ROUTE']) {
    assert.equal(serialized.includes(privateText), false);
  }
  const restored = await decryptActivity(JSON.parse(serialized), passphrase);
  assert.deepEqual(restored.bytes, activity);
  assert.equal(restored.name, originalName);
  assert.deepEqual(activity, new TextEncoder().encode('<gpx><trkpt lat="12.345678" lon="45.678912">SYNTHETIC PRIVATE ROUTE</trkpt></gpx>'));
});

test('archives use fresh salt and iv even for the same data and passphrase', async () => {
  const first = await encryptActivity(activity, passphrase);
  const second = await encryptActivity(activity, passphrase);
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext, second.ciphertext);
  const restored = await decryptActivity(first, passphrase);
  assert.equal(restored.name, '');
  assert.deepEqual(restored.bytes, activity);
});

test('ArrayBuffers, byte subarrays, and UTF-8 filenames round trip', async () => {
  const data = new Uint8Array([10, 20, 30, 40, 50]);
  for (const input of [data.buffer, data.subarray(1, 4)]) {
    const envelope = await encryptActivity(input, passphrase, 'carrera-mañana-🏃.fit');
    const restored = await decryptActivity(envelope, passphrase);
    assert.deepEqual(restored.bytes, input instanceof Uint8Array ? input : new Uint8Array(input));
    assert.equal(restored.name, 'carrera-mañana-🏃.fit');
  }
});

test('wrong passwords and modified ciphertext, iv, or salt cannot decrypt', async () => {
  const envelope = await encryptActivity(activity, passphrase, originalName);
  await assert.rejects(decryptActivity(envelope, 'wrong password'), /incorrect or the archive was modified/);
  // Short passwords are allowed by decryption for compatibility; they fail
  // authentication here, rather than being blocked by the encryption policy.
  await assert.rejects(decryptActivity(envelope, 'x'), /incorrect or the archive was modified/);
  for (const field of ['ciphertext', 'iv', 'salt']) {
    const changed = copy(envelope);
    const bytes = Buffer.from(changed[field], 'base64');
    bytes[0] ^= 1;
    changed[field] = bytes.toString('base64');
    await assert.rejects(decryptActivity(changed, passphrase), /incorrect or the archive was modified/);
  }
});

test('encryption enforces size, password, and optional filename bounds before work', async () => {
  assert.equal(MIN_PASSPHRASE_LENGTH, 12);
  for (const password of ['', 'x'.repeat(11), 123456789012]) {
    await assert.rejects(encryptActivity(activity, password), /at least 12 characters/);
  }
  for (const bytes of [new Uint8Array(0), new Uint8Array(MAX_ACTIVITY_BYTES + 1)]) {
    await assert.rejects(encryptActivity(bytes, passphrase), /between 1 byte and 20 MiB/);
  }
  for (const invalid of ['private data', [1, 2, 3], new DataView(new ArrayBuffer(3)), null]) {
    await assert.rejects(encryptActivity(invalid, passphrase), /ArrayBuffer or Uint8Array/);
  }
  await assert.rejects(encryptActivity(activity, passphrase, 123), /filename must be text/);
  await assert.rejects(encryptActivity(activity, passphrase, 'x'.repeat(MAX_FILENAME_BYTES + 1)), /filename is too long/);
  await assert.rejects(encryptActivity(activity, passphrase, '🏃'.repeat(MAX_FILENAME_BYTES / 4 + 1)), /filename is too long/);
  const minimal = await encryptActivity(new Uint8Array([1]), 'x'.repeat(12), 'x'.repeat(MAX_FILENAME_BYTES));
  assert.deepEqual((await decryptActivity(minimal, 'x'.repeat(12))).bytes, new Uint8Array([1]));
});

test('decryption refuses unsupported metadata, excessive KDF work, and malformed encoding before derivation', async () => {
  const envelope = await encryptActivity(activity, passphrase);
  for (const mutate of [
    (value) => { value.schema = 'other'; },
    (value) => { value.cipher = 'AES-128-GCM'; },
    (value) => { value.kdf = 'PBKDF2-SHA-1'; },
    (value) => { value.iterations = 2_000_000_000; },
    (value) => { value.iterations = 1; },
    (value) => { value.iterations = '600000'; },
    (value) => { value.filename = originalName; },
    (value) => { value.gps = [12.34, 45.67]; },
    (value) => { value.salt = 'AAAA'; },
    (value) => { value.iv = 'AAAA'; },
    (value) => { value.iv = value.iv.slice(0, -1); },
    (value) => { value.ciphertext = 'AAAA'; },
    (value) => { value.ciphertext += '\n'; },
    (value) => { value.ciphertext = '!!!='; },
    (value) => { value.ciphertext = 'A'.repeat(MAX_VAULT_JSON_BYTES + 4); },
    (value) => { delete value.salt; },
  ]) {
    const changed = copy(envelope);
    mutate(changed);
    await assert.rejects(decryptActivity(changed, passphrase), /Unsupported|Invalid/);
  }
  for (const invalid of [null, undefined, [], 'archive']) {
    await assert.rejects(decryptActivity(invalid, passphrase), /Unsupported/);
  }
  const hidden = copy(envelope);
  Object.defineProperty(hidden, 'name', { value: originalName, enumerable: false });
  await assert.rejects(decryptActivity(hidden, passphrase), /Unsupported/);
  const accessor = copy(envelope);
  Object.defineProperty(accessor, 'iterations', { get() { throw new Error('must not invoke'); } });
  await assert.rejects(decryptActivity(accessor, passphrase), /Unsupported/);
});

test('canonical base64 is enforced even when permissive decoders would accept it', async () => {
  const envelope = await encryptActivity(new Uint8Array([1]), passphrase);
  // A 16-byte salt ends in two padding characters. Altering its ignored bits
  // preserves decoded bytes in permissive decoders but is not canonical.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const altered = copy(envelope);
  const index = alphabet.indexOf(altered.salt.at(-3));
  altered.salt = `${altered.salt.slice(0, -3)}${alphabet[index + 1]}==`;
  assert.deepEqual(Buffer.from(altered.salt, 'base64'), Buffer.from(envelope.salt, 'base64'));
  await assert.rejects(decryptActivity(altered, passphrase), /Invalid encrypted activity encoding/);
});
