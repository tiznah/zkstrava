import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import * as snarkjs from 'snarkjs';
import {SHARE_SCHEMA,createShareBundle,verifyShareBundle,publicBundleDigest,canonicalPublicBundle} from '../src/share-bundle.js';
import {CIRCUIT_ID} from '../src/proof.js';
import {createCertificate} from '../src/certificate.js';
import {generateRecoveryKey,encryptActivityWithKey} from '../src/vault.js';

const recipient='0x1234567890abcdef1234567890abcdef12345678';
const otherRecipient='0x1234567890abcdef1234567890abcdef12345679';
const chainId=46630;
const originalFetch=globalThis.fetch,originalRuntime=globalThis.snarkjs;
let bundle;
before(async()=>{
 globalThis.fetch=async(url)=>{assert.equal(url,`./zk/${CIRCUIT_ID}.vkey.json`);return new Response(await readFile(resolve('public',url)));};
 globalThis.snarkjs={groth16:{verify:snarkjs.groth16.verify,fullProve:(input,wasm,zkey)=>snarkjs.groth16.fullProve(input,resolve('public',wasm),resolve('public',zkey),undefined,undefined,{singleThread:true})}};
 bundle=await createShareBundle(6400,5000,recipient,chainId);
});
after(async()=>{globalThis.fetch=originalFetch;globalThis.snarkjs=originalRuntime;await globalThis.curve_bn128?.terminate();});
const copy=(value)=>structuredClone(value);
const reorder=(value)=>Array.isArray(value)?value.map(reorder):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).reverse().map(([key,item])=>[key,reorder(item)])):value;

test('public milestones require a real wallet-bound proof and expose only public claim fields',async()=>{
 assert.equal(await verifyShareBundle(bundle),true);
 assert.equal(bundle.schema,SHARE_SCHEMA);assert.equal(SHARE_SCHEMA,'zkstrava-public-milestone/v3');
 assert.deepEqual(Object.keys(bundle),['schema','certificate','proof']);
 assert.equal(bundle.proof.thresholdMeters,5000);assert.equal(bundle.proof.recipient,recipient);assert.equal(bundle.proof.chainId,chainId);
 assert.deepEqual(bundle.proof.publicSignals,[bundle.proof.commitment,'5000',BigInt(recipient).toString(),String(chainId)]);
 const text=canonicalPublicBundle(bundle);
 for(const privateField of ['distanceMeters','gps','route','filename','ciphertext','recoveryKey','salt','duration','heartRate','rawHash','fileHash'])assert.ok(!text.includes('"'+privateField+'"'),privateField);
 assert.deepEqual(JSON.parse(text),bundle);
});

test('canonical public serialization and digest are stable across nested property order',async()=>{
 const digest=await publicBundleDigest(bundle);assert.match(digest,/^0x[0-9a-f]{64}$/);
 const reordered=reorder(bundle);assert.equal(await verifyShareBundle(reordered),true);
 assert.equal(canonicalPublicBundle(reordered),canonicalPublicBundle(bundle));
 assert.equal(await publicBundleDigest(reordered),digest);
});

test('missing, fake, malformed, and old proofless share envelopes are rejected',async()=>{
 const missing=copy(bundle);delete missing.proof;
 const malformed=copy(bundle);malformed.proof.proof.pi_b=[['1','2']];
 const variants=[null,[],{},missing,{...bundle,proof:null},{...bundle,proof:undefined},{...bundle,proof:{}},{...bundle,proof:true},malformed,{...bundle,schema:'zkstrava-public-milestone/v2',proof:null},{...bundle,schema:'zkstrava-public-milestone/v2'}];
 for(const value of variants){
  assert.equal(await verifyShareBundle(value),false);
  await assert.rejects(publicBundleDigest(value),/Invalid public milestone/);
 }
});

test('valid proof statements cannot be retargeted or combined with a different certificate goal',async()=>{
 const mismatched=copy(bundle);mismatched.certificate=await createCertificate(6000);
 assert.equal(await verifyShareBundle(mismatched),false);
 const changedCertificate=copy(bundle);changedCertificate.certificate.thresholdMeters=6000;
 assert.equal(await verifyShareBundle(changedCertificate),false);
 for(const mutate of [
  value=>{value.proof.recipient=otherRecipient;value.proof.publicSignals[2]=BigInt(otherRecipient).toString();},
  value=>{value.proof.chainId=4663;value.proof.publicSignals[3]='4663';},
  value=>{value.proof.thresholdMeters=6000;value.proof.publicSignals[1]='6000';},
  value=>{value.proof.proof.pi_a[0]=(BigInt(value.proof.proof.pi_a[0])+1n).toString();},
  value=>{value.proof.commitment=(BigInt(value.proof.commitment)+1n).toString();value.proof.publicSignals[0]=value.proof.commitment;},
 ]){
  const changed=copy(bundle);mutate(changed);assert.equal(await verifyShareBundle(changed),false);
 }
});

test('public share validation rejects private fields at every envelope level and encrypted archives',async()=>{
 for(const privateField of ['gps','route','distanceMeters','ciphertext','recoveryKey','filename','salt','rawHash','fileHash']){
  for(const level of [value=>value,value=>value.certificate,value=>value.certificate.publicKey,value=>value.proof,value=>value.proof.proof]){
   const changed=copy(bundle);level(changed)[privateField]='private';
   assert.equal(await verifyShareBundle(changed),false,`${privateField} must not cross the share boundary`);
  }
 }
 const archive=await encryptActivityWithKey(new TextEncoder().encode('secret GPS'),generateRecoveryKey(),'private.gpx');
 assert.equal(await verifyShareBundle(archive),false);
 await assert.rejects(publicBundleDigest(archive),/Invalid public milestone/);
});

test('share creation rejects unmet goals and requires an explicit recipient and network',async()=>{
 await assert.rejects(createShareBundle(4999,5000,recipient,chainId),/does not reach/);
 await assert.rejects(createShareBundle(6400,5000),/Recipient must/);
 await assert.rejects(createShareBundle(6400,5000,recipient),/Chain ID/);
 await assert.rejects(createShareBundle(6400,5000,true),/Recipient must/);
});
