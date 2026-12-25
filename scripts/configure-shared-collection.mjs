import {readFile,writeFile,rename,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {JsonRpcProvider,getAddress} from 'ethers';
import {networkConfig} from '../src/networks.js';
import {validateSharedConfiguration} from '../src/shared-collection.js';
import {validateDeploymentRecord} from '../src/deployment-record.js';
const root=fileURLToPath(new URL('../',import.meta.url));
const artifact=JSON.parse(await readFile(resolve(root,'public/nft/PrivateMiles.json'),'utf8'));
const flags=new Map();
for(let i=2;i<process.argv.length;i++){const flag=process.argv[i];if(flag==='--replace'){flags.set(flag,true);continue;}if(!['--deployment','--rpc'].includes(flag)||!process.argv[i+1])throw new Error('Use --deployment path/to/shared-deployment.json; optional --rpc URL and --replace.');flags.set(flag,process.argv[++i]);}
if(!flags.has('--deployment'))throw new Error('A confirmed public deployment record is required: --deployment path/to/shared-deployment.json');
const record=validateDeploymentRecord(JSON.parse(await readFile(resolve(flags.get('--deployment')),'utf8')));
const network=record.network;
const chain=networkConfig(network);const address=getAddress(record.address);
const file=resolve(root,'public/nft/shared-collection.json');
const current=validateSharedConfiguration(JSON.parse(await readFile(file,'utf8')));
const existing=current.collections[network].address;
if(existing&&existing!==address&&!flags.get('--replace'))throw new Error('A shared collection is already configured. Keep it, or explicitly use --replace for a reviewed migration.');
const provider=new JsonRpcProvider(flags.get('--rpc')||chain.rpcUrls[0]);
try{
 const actualNetwork=await provider.getNetwork();if(actualNetwork.chainId!==BigInt(chain.chainId))throw new Error('RPC chain ID mismatch.');
 const code=await provider.getCode(address);if(code.toLowerCase()!==artifact.runtimeBytecode.toLowerCase())throw new Error('Address does not contain this version of the soulbound contract. Configuration unchanged.');
 {const receipt=await provider.getTransactionReceipt(record.transactionHash);if(!receipt||receipt.status!==1||!receipt.contractAddress||getAddress(receipt.contractAddress)!==address)throw new Error('A successful matching collection deployment receipt is required.');}
 const next=JSON.parse(JSON.stringify(current));next.collections[network]={chainId:Number(BigInt(chain.chainId)),address,deploymentTransaction:record.transactionHash};
 validateSharedConfiguration(next);const temporary=file+'.'+process.pid+'.tmp';
 try{await writeFile(temporary,JSON.stringify(next,null,2)+'\n');await rename(temporary,file);}finally{await rm(temporary,{force:true});}
 console.log(`Verified shared soulbound collection on ${chain.chainName}: ${address}. Rebuild and publish the site to activate it for every runner.`);
}finally{provider.destroy();}
