import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import * as snarkjs from 'snarkjs';
import {estimateMint,mintAchievement} from '../src/nft.js';
import {createShareBundle} from '../src/share-bundle.js';
import {CIRCUIT_ID} from '../src/proof.js';

const recipient='0x1234567890abcdef1234567890abcdef12345678';
const otherRecipient='0x1234567890abcdef1234567890abcdef12345679';
const collection='0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';
const originalFetch=globalThis.fetch,originalRuntime=globalThis.snarkjs;
let bundle;
before(async()=>{
 globalThis.fetch=async(url)=>{assert.equal(url,`./zk/${CIRCUIT_ID}.vkey.json`);return new Response(await readFile(resolve('public',url)));};
 globalThis.snarkjs={groth16:{verify:snarkjs.groth16.verify,fullProve:(input,wasm,zkey)=>snarkjs.groth16.fullProve(input,resolve('public',wasm),resolve('public',zkey),undefined,undefined,{singleThread:true})}};
 bundle=await createShareBundle(6400,5000,recipient,46630);
});
after(async()=>{globalThis.fetch=originalFetch;globalThis.snarkjs=originalRuntime;await globalThis.curve_bn128?.terminate();});

function wallet(account=recipient,chainId='0xb626'){
 const requests=[];
 return {requests,async request({method}){
  requests.push(method);
  if(method==='eth_chainId')return chainId;
  if(method==='eth_accounts'||method==='eth_requestAccounts')return [account];
  throw new Error(`Unexpected wallet request: ${method}`);
 }};
}

test('proofless and malformed milestones cannot contact the wallet for estimation or minting',async()=>{
 const missing=structuredClone(bundle);delete missing.proof;
 const fake=structuredClone(bundle);fake.proof.proof.pi_a[0]=(BigInt(fake.proof.proof.pi_a[0])+1n).toString();
 for(const value of [missing,{...bundle,proof:null},{...bundle,proof:{}},{...bundle,schema:'zkstrava-public-milestone/v2',proof:null},{...bundle,gps:'private'},fake]){
  for(const operation of [estimateMint,mintAchievement]){
   const provider=wallet();let submitted=false;
   await assert.rejects(operation(provider,'testnet',collection,value,()=>{submitted=true;}),/Invalid public milestone/);
   assert.deepEqual(provider.requests,[]);assert.equal(submitted,false);
  }
 }
});

test('a valid proof for another network cannot trigger any wallet request',async()=>{
 for(const operation of [estimateMint,mintAchievement]){
  const provider=wallet();
  await assert.rejects(operation(provider,'mainnet',collection,bundle),/proof belongs to a different network/);
  assert.deepEqual(provider.requests,[]);
 }
});

test('a valid proof cannot estimate or send when the connected wallet differs from its recipient',async()=>{
 for(const operation of [estimateMint,mintAchievement]){
  const provider=wallet(otherRecipient);
  await assert.rejects(operation(provider,'testnet',collection,bundle),/wallet named in this proof/);
  assert.ok(provider.requests.includes('eth_accounts'));
  assert.ok(provider.requests.every(method=>['eth_chainId','eth_accounts','eth_requestAccounts'].includes(method)));
 }
});

test('the selected proof network must also match the wallet network before estimation or sending',async()=>{
 for(const operation of [estimateMint,mintAchievement]){
  const provider=wallet(recipient,'0x1237');
  await assert.rejects(operation(provider,'testnet',collection,bundle),/Switch your wallet to the selected Robinhood network first/);
  assert.deepEqual(provider.requests,['eth_chainId']);
 }
});
