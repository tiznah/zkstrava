import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CERTIFICATE_SCHEMA, MAX_CERTIFICATE_BYTES, MAX_THRESHOLD_METERS,
  achievementForDisplay, createCertificate, verifyCertificate,
} from '../src/certificate.js';

const copy = (value) => JSON.parse(JSON.stringify(value));
const changeFirst = (value) => `${value[0] === 'A' ? 'B' : 'A'}${value.slice(1)}`;

test('self-attested certificates have a valid local signature and only public goal fields', async () => {
  const certificate = await createCertificate(5000);
  assert.deepEqual(Object.keys(certificate), ['schema', 'type', 'thresholdMeters', 'id', 'publicKey', 'signature']);
  assert.equal(certificate.schema, CERTIFICATE_SCHEMA);
  assert.equal(certificate.type, 'self-attested');
  assert.equal(certificate.thresholdMeters, 5000);
  assert.match(certificate.id, /^[0-9a-f]{32}$/);
  assert.deepEqual(Object.keys(certificate.publicKey), ['kty', 'crv', 'x', 'y']);
  assert.equal(Buffer.from(certificate.signature, 'base64url').byteLength, 64);
  assert.ok(Buffer.byteLength(JSON.stringify(certificate)) < MAX_CERTIFICATE_BYTES);
  assert.equal(await verifyCertificate(certificate), true);
  assert.deepEqual(achievementForDisplay(certificate), {
    thresholdMeters: 5000, id: certificate.id, label: '5 km goal', attestation: 'Self-attested',
  });
  assert.equal(await verifyCertificate(copy(certificate)), true);
});

test('each certificate uses a fresh random id and public key', async () => {
  const first = await createCertificate(5000);
  const second = await createCertificate(5000);
  assert.notEqual(first.id, second.id);
  assert.notDeepEqual(first.publicKey, second.publicKey);
  assert.notEqual(first.signature, second.signature);
  assert.equal(await verifyCertificate(first), true);
  assert.equal(await verifyCertificate(second), true);
});

test('the signature covers the goal, id and public key independently of property order', async () => {
  const certificate = await createCertificate(5000);
  const reordered = Object.fromEntries(Object.entries(copy(certificate)).reverse());
  reordered.publicKey = Object.fromEntries(Object.entries(reordered.publicKey).reverse());
  assert.equal(await verifyCertificate(reordered), true);
  for (const mutate of [
    (value) => { value.thresholdMeters = 10000; },
    (value) => { value.id = '0'.repeat(32); },
    (value) => { value.publicKey.x = changeFirst(value.publicKey.x); },
    (value) => { value.publicKey.y = changeFirst(value.publicKey.y); },
    (value) => { value.signature = changeFirst(value.signature); },
  ]) {
    const changed = copy(certificate);
    mutate(changed);
    assert.equal(await verifyCertificate(changed), false);
  }
  const second = await createCertificate(5000);
  const substitutedKey = { ...certificate, publicKey: second.publicKey };
  assert.equal(await verifyCertificate(substitutedKey), false);
});

test('strict certificate validation rejects unsupported fields, private keys and malformed encodings', async () => {
  const certificate = await createCertificate(5000);
  for (const mutate of [
    (value) => { value.schema = 'garmin-authenticated/v1'; },
    (value) => { value.type = 'verified-run'; },
    (value) => { value.thresholdMeters = '5000'; },
    (value) => { value.thresholdMeters = 0; },
    (value) => { value.thresholdMeters = MAX_THRESHOLD_METERS + 1; },
    (value) => { value.thresholdMeters = 1.5; },
    (value) => { value.id += '\n'; },
    (value) => { value.id = 'f'.repeat(100000); },
    (value) => { value.publicKey.d = 'private-key'; },
    (value) => { value.publicKey.ext = true; },
    (value) => { value.publicKey.crv = 'P-384'; },
    (value) => { value.publicKey.x += '='; },
    (value) => { value.publicKey.y = '!'.repeat(43); },
    (value) => { value.signature += '='; },
    (value) => { value.signature = value.signature.slice(1); },
    (value) => { value.gps = [[12, 23]]; },
    (value) => { value.distanceMeters = 6543; },
    (value) => { value.filename = 'home-route.fit'; },
    (value) => { value.date = '2026-01-01'; },
    (value) => { value.duration = 1200; },
    (value) => { delete value.type; },
  ]) {
    const changed = copy(certificate);
    mutate(changed);
    assert.equal(await verifyCertificate(changed), false);
  }
  for (const invalid of [null, undefined, [], 'certificate', 5000]) {
    assert.equal(await verifyCertificate(invalid), false);
  }
  const hidden = copy(certificate);
  Object.defineProperty(hidden, 'gps', { value: 'private', enumerable: false });
  assert.equal(await verifyCertificate(hidden), false);
  const symbol = copy(certificate);
  symbol[Symbol('private')] = 'data';
  assert.equal(await verifyCertificate(symbol), false);
  const accessor = copy(certificate);
  Object.defineProperty(accessor, 'thresholdMeters', { get() { throw new Error('must not invoke'); } });
  assert.equal(await verifyCertificate(accessor), false);
});

test('certificate API validates goal bounds and rejects unsupported display data', async () => {
  for (const invalid of [0, -1, 0.5, Infinity, NaN, '5000', MAX_THRESHOLD_METERS + 1]) {
    await assert.rejects(createCertificate(invalid), /whole-meter goal/);
  }
  for (const threshold of [1, MAX_THRESHOLD_METERS]) {
    const certificate = await createCertificate(threshold);
    assert.equal(await verifyCertificate(certificate), true);
  }
  assert.throws(() => achievementForDisplay({ thresholdMeters: 5000, gps: 'private' }), /Unsupported/);
});
