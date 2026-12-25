import {getAddress,ZeroAddress} from 'ethers';
import configuration from '../public/nft/shared-collection.json' with {type:'json'};
import {networkConfig} from './networks.js';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)&&Object.getOwnPropertyDescriptor(v,k)?.get===undefined);
export const SHARED_COLLECTION_SCHEMA='zkstrava-shared-collection/v1';
export function validateSharedConfiguration(value){
 if(!exact(value,['schema','collections'])||value.schema!==SHARED_COLLECTION_SCHEMA||!exact(value.collections,['testnet','mainnet']))throw new Error('Invalid shared collection configuration.');
 const collections={};
 for(const key of ['testnet','mainnet']){
  const item=value.collections[key];
  if(!exact(item,['chainId','address','deploymentTransaction'])||item.chainId!==Number(BigInt(networkConfig(key).chainId)))throw new Error('Shared collection chain mismatch.');
  let address=null;
  if(item.address!==null){if(typeof item.address!=='string')throw new Error('Invalid shared collection address.');address=getAddress(item.address);if(address===ZeroAddress)throw new Error('The shared collection cannot use the zero address.');}
  const tx=item.deploymentTransaction;
  if(tx!==null&&(typeof tx!=='string'||!/^0x[0-9a-fA-F]{64}$/.test(tx)))throw new Error('Invalid deployment transaction.');
  if(address===null&&tx!==null)throw new Error('A deployment transaction needs a collection address.');
  collections[key]=Object.freeze({chainId:item.chainId,address,deploymentTransaction:tx});
 }
 return Object.freeze({schema:SHARED_COLLECTION_SCHEMA,collections:Object.freeze(collections)});
}
export const SHARED_CONFIGURATION=validateSharedConfiguration(configuration);
export function sharedCollection(key){networkConfig(key);return SHARED_CONFIGURATION.collections[key];}
export function requireSharedCollection(key){const collection=sharedCollection(key);if(!collection.address)throw new Error('The shared soulbound collection has not been activated on this network. The site operator must deploy and configure it once.');return collection.address;}
