import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import * as snarkjs from 'snarkjs';
import { CIRCUIT_ID, generateProof, verifyProof } from '../src/proof.js';

const nativeFetch = globalThis.fetch, nativeRuntime = globalThis.snarkjs;
after(async () => {
  globalThis.fetch = nativeFetch;
  globalThis.snarkjs = nativeRuntime;
  await globalThis.curve_bn128?.terminate();
});

test('real proof generation and verification keep all assets inside a nested Swarm release', async () => {
  const base = `https://gateway.example/bzz/${'a'.repeat(64)}/`;
  const observed = [];
  function asset(url) {
    assert.match(url, /^\.\/zk\//);
    const resolved = new URL(url, base);
    assert.ok(resolved.href.startsWith(`${base}zk/`));
    observed.push(resolved.pathname);
    return resolve('public', url);
  }
  globalThis.fetch = async url => new Response(await readFile(asset(url)));
  globalThis.snarkjs = { groth16: {
    verify: snarkjs.groth16.verify,
    fullProve: (input, wasm, zkey) => snarkjs.groth16.fullProve(input, asset(wasm), asset(zkey), undefined, undefined, { singleThread: true }),
  }};
  const bundle = await generateProof(6400, 5000, '0x1111111111111111111111111111111111111111', 46630);
  assert.equal(await verifyProof(bundle), true);
  assert.deepEqual(observed.map(path => path.split('/').at(-1)).sort(), [`${CIRCUIT_ID}.vkey.json`, `${CIRCUIT_ID}.wasm`, `${CIRCUIT_ID}.zkey`].sort());
});

test('both static pages and their downloadable assets work beneath the same release reference', async () => {
  const base = `https://gateway.example/bzz/${'a'.repeat(64)}/`;
  for (const page of ['index.html', 'collection-setup.html']) {
    const html = await readFile(resolve('swarm-dist', page), 'utf8');
    for (const [, value] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (/^(https?:|#|data:|blob:)/.test(value)) continue;
      const url = new URL(value, new URL(page, base));
      assert.ok(url.href.startsWith(base), `${value} escaped the Swarm reference`);
      await stat(resolve('swarm-dist', decodeURIComponent(url.pathname.slice(new URL(base).pathname.length))));
    }
  }
});

function zipNames(bytes) {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0);
  const count = bytes.readUInt16LE(end + 10), names = [];
  let offset = bytes.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
    const length = bytes.readUInt16LE(offset + 28);
    names.push(bytes.subarray(offset + 46, offset + 46 + length).toString());
    offset += 46 + length + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  return names;
}

test('release and source archives exclude identities, dependencies and recursive build outputs', async () => {
  const source = zipNames(await readFile('swarm-dist/downloads/zkstrava-source.zip'));
  assert.ok(source.includes('zkstrava/SWARM.md'));
  assert.ok(source.includes('zkstrava/scripts/build-swarm.mjs'));
  for (const name of source) assert.doesNotMatch(name, /\/(?:\.git|\.openai|node_modules|work|dist|local-dist|swarm-dist)\//);
  const release = zipNames(await readFile('work/zkstrava-swarm.zip'));
  for (const name of ['website/index.html','website/collection-setup.html','website/downloads/zkstrava-local.zip','START_HERE.md','SHA256SUMS.txt']) assert.ok(release.includes(name));
  assert.ok(!release.some(name => /\.(?:zkey|wasm)$/.test(name)));
});
