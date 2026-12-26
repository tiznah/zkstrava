import { verifyCertificate, createCertificate } from './certificate.js';
import { generateProof, verifyProof } from './proof.js';
export const SHARE_SCHEMA='zkstrava-public-milestone/v3';
export const MAX_SHARE_BYTES=100*1024;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)&&Object.getOwnPropertyDescriptor(v,k)?.get===undefined);
export async function createShareBundle(distanceMeters,thresholdMeters,recipient,chainId){
 if(!Number.isSafeInteger(distanceMeters)||distanceMeters<thresholdMeters)throw new Error('This activity does not reach the goal.');
 const proof=await generateProof(distanceMeters,thresholdMeters,recipient,chainId);
 const certificate=await createCertificate(thresholdMeters);
 return {schema:SHARE_SCHEMA,certificate,proof};
}
export async function verifyShareBundle(value){
 try{
  if(!exact(value,['schema','certificate','proof'])||value.schema!==SHARE_SCHEMA)return false;
  if(!(await verifyCertificate(value.certificate)))return false;
  if(value.proof===null)return false;
  return value.proof.thresholdMeters===value.certificate.thresholdMeters&&await verifyProof(value.proof);
 }catch{return false;}
}
export function canonicalPublicBundle(value){
 const c=value.certificate;
 return JSON.stringify({schema:SHARE_SCHEMA,certificate:{schema:c.schema,type:c.type,thresholdMeters:c.thresholdMeters,id:c.id,publicKey:{kty:c.publicKey.kty,crv:c.publicKey.crv,x:c.publicKey.x,y:c.publicKey.y},signature:c.signature},proof:{schema:value.proof.schema,protocol:value.proof.protocol,circuitId:value.proof.circuitId,commitment:value.proof.commitment,thresholdMeters:value.proof.thresholdMeters,recipient:value.proof.recipient,chainId:value.proof.chainId,publicSignals:[...value.proof.publicSignals],proof:{pi_a:[...value.proof.proof.pi_a],pi_b:value.proof.proof.pi_b.map(r=>[...r]),pi_c:[...value.proof.proof.pi_c],protocol:value.proof.proof.protocol,curve:value.proof.proof.curve}}});
}
export async function publicBundleDigest(value){
 if(!(await verifyShareBundle(value)))throw new Error('Invalid public milestone. GPS archives and keys are never accepted.');
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonicalPublicBundle(value))));
 return '0x'+Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('');
}
