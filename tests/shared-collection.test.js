import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSharedConfiguration,sharedCollection,requireSharedCollection,SHARED_COLLECTION_SCHEMA} from '../src/shared-collection.js';
import {createDeploymentRecord,validateDeploymentRecord} from '../src/deployment-record.js';
import {estimateSharedMint,mintSharedAchievement} from '../src/nft.js';
const fixture=()=>({schema:SHARED_COLLECTION_SCHEMA,collections:{testnet:{chainId:46630,address:null,deploymentTransaction:null},mainnet:{chainId:4663,address:null,deploymentTransaction:null}}});
const address='0x1111111111111111111111111111111111111111',hash='0x'+'a'.repeat(64);
test('one pinned collection per chain is validated and normalized; unset means unavailable',()=>{
 const f=fixture();f.collections.testnet.address=address;f.collections.testnet.deploymentTransaction=hash;const result=validateSharedConfiguration(f);assert.equal(result.collections.testnet.address,address);assert.equal(result.collections.mainnet.address,null);assert.ok(Object.isFrozen(result.collections.testnet));
 assert.equal(sharedCollection('testnet').chainId,46630);assert.equal(sharedCollection('mainnet').chainId,4663);
});
test('private data, arbitrary networks, chain mismatch and invalid addresses cannot enter shared configuration',()=>{
 for(const mutate of [x=>x.gps='private',x=>x.collections.other={},x=>x.collections.mainnet.chainId=46630,x=>x.collections.testnet.address='0x'+'0'.repeat(40),x=>x.collections.testnet.address='bad',x=>x.collections.testnet.deploymentTransaction=hash,x=>x.collections.mainnet.privateKey='secret']){const f=fixture();mutate(f);assert.throws(()=>validateSharedConfiguration(f));}
});
test('public deployment records bind network, code version, address and transaction without secrets',()=>{
 const record=createDeploymentRecord('testnet',address,hash);assert.deepEqual(Object.keys(record),['schema','network','chainId','address','transactionHash','runtimeCodeHash']);assert.deepEqual(validateDeploymentRecord(record),record);
 for(const change of [{chainId:4663},{runtimeCodeHash:hash},{recoveryKey:'private'},{network:'other'}])assert.throws(()=>validateDeploymentRecord({...record,...change}));
});
test('unset shared collections stop runner wallet operations before any provider request',async()=>{
 let calls=0;const provider={request(){calls++;throw Error('Wallet must not be called');}};
 for(const key of ['testnet','mainnet'])if(!sharedCollection(key).address){assert.throws(()=>requireSharedCollection(key),/not been activated/);await assert.rejects(estimateSharedMint(provider,key,{}),/not been activated/);await assert.rejects(mintSharedAchievement(provider,key,{}),/not been activated/);}
 assert.equal(calls,0);
});
