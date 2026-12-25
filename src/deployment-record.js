import {getAddress,ZeroAddress,keccak256} from 'ethers';
import {networkConfig} from './networks.js';
import artifact from '../public/nft/PrivateMiles.json' with {type:'json'};
export const DEPLOYMENT_SCHEMA='zkstrava-shared-deployment/v1';
export function createDeploymentRecord(network,address,transactionHash){
 const chainId=Number(BigInt(networkConfig(network).chainId));
 const normalized=getAddress(address);if(normalized===ZeroAddress)throw new Error('Invalid deployed collection.');
 if(typeof transactionHash!=='string'||!/^0x[0-9a-fA-F]{64}$/.test(transactionHash))throw new Error('Invalid deployment transaction hash.');
 return {schema:DEPLOYMENT_SCHEMA,network,chainId,address:normalized,transactionHash,runtimeCodeHash:keccak256(artifact.runtimeBytecode)};
}
export function validateDeploymentRecord(value){
 const keys=['schema','network','chainId','address','transactionHash','runtimeCodeHash'];
 if(!value||typeof value!=='object'||Array.isArray(value)||Reflect.ownKeys(value).length!==keys.length||!keys.every(k=>Object.hasOwn(value,k)&&Object.getOwnPropertyDescriptor(value,k)?.get===undefined)||value.schema!==DEPLOYMENT_SCHEMA)throw new Error('Invalid shared deployment record.');
 const expected=createDeploymentRecord(value.network,value.address,value.transactionHash);
 if(value.chainId!==expected.chainId||value.runtimeCodeHash!==expected.runtimeCodeHash)throw new Error('The deployment record belongs to another chain or contract version.');
 return expected;
}
