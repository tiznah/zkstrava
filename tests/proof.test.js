import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as snarkjs from 'snarkjs';
import { poseidon4 } from 'poseidon-lite';
import { CIRCUIT_ID, PROOF_SCHEMA, VERIFICATION_KEY_SHA256, generateProof, verifyProof } from '../src/proof.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const asset = (url) => path.join(root, 'public', String(url));
const recipient = '0x1234567890abcdef1234567890abcdef12345678';
const otherRecipient = '0x1234567890abcdef1234567890abcdef12345679';
const chainId = 46630;
const nativeFetch = globalThis.fetch;
const nativeRuntime = globalThis.snarkjs;
let bundle;
let lastPrivateInput;

before(async () => {
  globalThis.fetch = async (url) => {
    assert.equal(url, `./zk/${CIRCUIT_ID}.vkey.json`);
    return new Response(await readFile(asset(url)), { status: 200 });
  };
  globalThis.snarkjs = {
    groth16: {
      fullProve: (input, wasm, zkey) => {
        lastPrivateInput = input;
        return snarkjs.groth16.fullProve(input, asset(wasm), asset(zkey));
      },
      verify: snarkjs.groth16.verify,
    },
  };
  bundle = await generateProof(10_250, 5_000, recipient, chainId);
});

after(async () => {
  globalThis.fetch = nativeFetch;
  globalThis.snarkjs = nativeRuntime;
  // snarkjs caches worker threads globally in Node. Leave no background workers.
  await globalThis.curve_bn128?.terminate();
});

test('real Groth16 proof roundtrips with the exact pinned wallet and chain statement', async () => {
  assert.equal(await verifyProof(JSON.parse(JSON.stringify(bundle))), true);
  assert.equal(bundle.schema, PROOF_SCHEMA);
  assert.equal(bundle.circuitId, CIRCUIT_ID);
  assert.equal(bundle.recipient, recipient);
  assert.equal(bundle.chainId, chainId);
  assert.deepEqual(bundle.publicSignals, [bundle.commitment, '5000', BigInt(recipient).toString(), String(chainId)]);
  assert.equal(bundle.commitment, poseidon4([
    BigInt(lastPrivateInput.distanceMeters), BigInt(lastPrivateInput.salt), BigInt(recipient), BigInt(chainId),
  ]).toString());
  const vkey = await readFile(asset(`/zk/${CIRCUIT_ID}.vkey.json`));
  assert.equal(JSON.parse(vkey).nPublic, 4);
  assert.equal(createHash('sha256').update(vkey).digest('hex'), VERIFICATION_KEY_SHA256);
});

test('portable proof exposes only the claim, recipient, chain, commitment, and proof', () => {
  assert.deepEqual(Object.keys(bundle).sort(), ['circuitId', 'commitment', 'proof', 'protocol', 'publicSignals', 'schema', 'thresholdMeters', 'recipient', 'chainId'].sort());
  for (const field of ['distanceMeters', 'salt', 'fileName', 'fileHash', 'activity', 'route', 'timestamp', 'verificationKey']) {
    assert.equal(Object.hasOwn(bundle, field), false);
    assert.equal(Object.hasOwn(bundle.proof, field), false);
  }
});

test('fresh random salts produce distinct proofs at the threshold and recipient addresses are canonicalized', async () => {
  const mixedCaseRecipient = `0x${recipient.slice(2).toUpperCase()}`;
  const one = await generateProof(5_000, 5_000, mixedCaseRecipient, chainId);
  const two = await generateProof(5_000, 5_000, recipient, chainId);
  assert.equal(one.recipient, recipient);
  assert.notEqual(one.commitment, two.commitment);
  assert.equal(await verifyProof(one), true);
  assert.equal(await verifyProof(two), true);
});

test('rejects below-threshold distances, invalid ranges, missing recipient, and unsafe chain IDs', async () => {
  await assert.rejects(generateProof(4_999, 5_000, recipient, chainId), /does not reach/);
  for (const distance of [-1, 4_294_967_296, 5_000.5, NaN, Infinity, '10000']) {
    await assert.rejects(generateProof(distance, 5_000, recipient, chainId), /Distance must/);
  }
  for (const threshold of [0, -1, 1_000_001, 100.5, NaN, '5000']) {
    await assert.rejects(generateProof(10_000, threshold, recipient, chainId), /threshold/);
  }
  for (const address of [undefined, null, '', '0x123', '0x0000000000000000000000000000000000000000', `0x${'g'.repeat(40)}`, '1234567890123456789012345678901234567890']) {
    await assert.rejects(generateProof(10_000, 5_000, address, chainId), /Recipient must/);
  }
  for (const network of [undefined, null, 0, -1, 46630.5, NaN, Infinity, '46630', Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(generateProof(10_000, 5_000, recipient, network), /Chain ID/);
  }
});

test('circuit rejects bypassing distance, threshold, uint160 recipient, and uint64 chain constraints', async () => {
  const validInputs = { distanceMeters: '10250', thresholdMeters: '5000', salt: '123', recipient: BigInt(recipient).toString(), chainId: String(chainId) };
  const invalidInputs = [
    { distanceMeters: '4999' },
    { thresholdMeters: '0' },
    { distanceMeters: '1000001', thresholdMeters: '1000001' },
    { distanceMeters: '4294967296' },
    { thresholdMeters: '4294967296' },
    { distanceMeters: '21888242871839275222246405745257275088548364400416034343698204186575808495616' },
    { recipient: '0' },
    { recipient: (1n << 160n).toString() },
    { chainId: '0' },
    { chainId: (1n << 64n).toString() },
  ];
  for (const input of invalidInputs) {
    await assert.rejects(snarkjs.wtns.calculate({ ...validInputs, ...input }, asset(`/zk/${CIRCUIT_ID}.wasm`), { type: 'mem' }), /Assert Failed|Error/);
  }
  for (const boundary of [
    { distanceMeters: '1', thresholdMeters: '1', recipient: '1', chainId: '1' },
    { distanceMeters: '4294967295', thresholdMeters: '1000000', recipient: ((1n << 160n) - 1n).toString(), chainId: ((1n << 64n) - 1n).toString() },
  ]) {
    await assert.doesNotReject(snarkjs.wtns.calculate({ ...validInputs, ...boundary }, asset(`/zk/${CIRCUIT_ID}.wasm`), { type: 'mem' }));
  }
});

test('a valid proof cannot be retargeted to another recipient or chain', async () => {
  const wrongRecipient = structuredClone(bundle);
  wrongRecipient.recipient = otherRecipient;
  assert.equal(await verifyProof(wrongRecipient), false);
  wrongRecipient.publicSignals[2] = BigInt(otherRecipient).toString();
  assert.equal(await verifyProof(wrongRecipient), false);

  const wrongChain = structuredClone(bundle);
  wrongChain.chainId = 4663;
  assert.equal(await verifyProof(wrongChain), false);
  wrongChain.publicSignals[3] = '4663';
  assert.equal(await verifyProof(wrongChain), false);
});

test('rejects tampered thresholds, commitments, and proof points', async () => {
  const alteredThreshold = structuredClone(bundle);
  alteredThreshold.thresholdMeters = 4_000;
  assert.equal(await verifyProof(alteredThreshold), false);
  alteredThreshold.publicSignals[1] = '4000';
  assert.equal(await verifyProof(alteredThreshold), false);

  const alteredCommitment = structuredClone(bundle);
  alteredCommitment.commitment = (BigInt(bundle.commitment) + 1n).toString();
  alteredCommitment.publicSignals[0] = alteredCommitment.commitment;
  assert.equal(await verifyProof(alteredCommitment), false);

  const alteredProof = structuredClone(bundle);
  alteredProof.proof.pi_a[0] = (BigInt(bundle.proof.pi_a[0]) + 1n).toString();
  assert.equal(await verifyProof(alteredProof), false);
});

test('strict schema refuses old unbound proofs, alternate keys, encodings, and secret fields', async () => {
  const variants = [
    null, [], {},
    { ...bundle, circuitId: 'distance-threshold-v0-dev' },
    { ...bundle, schema: 'zkstrava-proof/v1' },
    { ...bundle, thresholdMeters: '5000' },
    { ...bundle, recipient: `0x${recipient.slice(2).toUpperCase()}` },
    { ...bundle, recipient: '0x0000000000000000000000000000000000000000' },
    { ...bundle, chainId: '46630' },
    { ...bundle, chainId: Number.MAX_SAFE_INTEGER + 1 },
    { ...bundle, publicSignals: [...bundle.publicSignals, '1'] },
    { ...bundle, publicSignals: [bundle.commitment, '05000', ...bundle.publicSignals.slice(2)] },
    { ...bundle, publicSignals: [bundle.commitment, 5000, ...bundle.publicSignals.slice(2)] },
    { ...bundle, verificationKey: {} },
    { ...bundle, distanceMeters: 10250 },
    { ...bundle, salt: '123' },
    { ...bundle, proof: { ...bundle.proof, curve: 'bls12381' } },
    { ...bundle, proof: { ...bundle.proof, pi_a: ['0', '0', '0'] } },
  ];
  for (const variant of variants) assert.equal(await verifyProof(variant), false);
});

test('a modified local verification key is rejected by its SHA-256 pin', async () => {
  const uncached = await import(`../src/proof.js?pin-test=${Date.now()}`);
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{"protocol":"groth16","curve":"bn128","nPublic":4}', { status: 200 });
  try {
    await assert.rejects(uncached.verifyProof(bundle), /does not match this app version/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
