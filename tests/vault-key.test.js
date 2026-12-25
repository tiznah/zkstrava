import test from 'node:test';
import assert from 'node:assert/strict';
import {generateRecoveryKey,encryptActivityWithKey,decryptActivityWithKey,PADDING_BLOCK_BYTES,MAX_ACTIVITY_BYTES} from '../src/vault.js';
const bytes=new TextEncoder().encode('<gpx><trkpt lat="27.975302" lon="-110.839127">PRIVATE GPS ONLY</trkpt></gpx>');
test('random-key AES-256-GCM encrypts GPS and filename with independent secret and padded length',async()=>{
 const key=generateRecoveryKey();assert.match(key,/^[\w-]{43}$/);assert.equal(Buffer.from(key,'base64url').length,32);
 const archive=await encryptActivityWithKey(bytes,key,'secret-home-route.gpx');
 assert.deepEqual(Object.keys(archive),['schema','cipher','padding','iv','ciphertext']);assert.equal(Buffer.from(archive.iv,'base64').length,12);
 assert.equal(Buffer.from(archive.ciphertext,'base64').length,PADDING_BLOCK_BYTES+16);
 const serialized=JSON.stringify(archive);for(const privateValue of [key,'secret-home-route.gpx','27.975302','-110.839127','PRIVATE GPS ONLY'])assert.ok(!serialized.includes(privateValue));
 const restored=await decryptActivityWithKey(JSON.parse(serialized),key);assert.deepEqual(restored.bytes,bytes);assert.equal(restored.name,'secret-home-route.gpx');
});
test('fresh keys and nonces randomize identical files; padding conceals exact short-file lengths',async()=>{
 const key=generateRecoveryKey(),key2=generateRecoveryKey();assert.notEqual(key,key2);
 const a=await encryptActivityWithKey(bytes,key),b=await encryptActivityWithKey(bytes,key),c=await encryptActivityWithKey(new Uint8Array(30000),key2);
 assert.notEqual(a.iv,b.iv);assert.notEqual(a.ciphertext,b.ciphertext);assert.equal(a.ciphertext.length,c.ciphertext.length);
 await assert.rejects(decryptActivityWithKey(a,key2),/key is incorrect|modified/);
});
test('modified archives fail authentication; private or unrecognized fields and bad keys are rejected',async()=>{
 const key=generateRecoveryKey(),a=await encryptActivityWithKey(bytes,key,'private.gpx');
 for(const field of ['iv','ciphertext']){const b=structuredClone(a);const value=Buffer.from(b[field],'base64');value[0]^=1;b[field]=value.toString('base64');await assert.rejects(decryptActivityWithKey(b,key),/incorrect|modified/);}
 for(const extra of ['key','gps','filename','nonce','salt']){const b={...a,[extra]:'private'};await assert.rejects(decryptActivityWithKey(b,key),/Unsupported/);}
 for(const keyInput of ['', 'password', key+'=',key.slice(1)])await assert.rejects(decryptActivityWithKey(a,keyInput),/recovery key/);
 await assert.rejects(decryptActivityWithKey({...a,padding:'none'},key),/Unsupported/);
 await assert.rejects(encryptActivityWithKey(new Uint8Array(MAX_ACTIVITY_BYTES+1),key),/20 MiB/);
});
test('byte subarrays and non-ASCII filenames survive encryption without buffer contamination',async()=>{
 const input=new Uint8Array([5,6,7,8,9]);const key=generateRecoveryKey();const envelope=await encryptActivityWithKey(input.subarray(1,4),key,'🏃mañana.fit');
 const result=await decryptActivityWithKey(envelope,key);assert.deepEqual(result.bytes,new Uint8Array([6,7,8]));assert.equal(result.name,'🏃mañana.fit');assert.deepEqual(input,new Uint8Array([5,6,7,8,9]));
});
