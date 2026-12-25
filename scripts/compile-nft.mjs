import solc from 'solc';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {CIRCUIT_ID,VERIFICATION_KEY_SHA256} from '../src/proof.js';
import {ART_PREFIX,ART_SUFFIX} from '../src/art.js';
const template=await readFile('contracts/PrivateMiles.template.sol','utf8');
const verifier=await readFile('contracts/DistanceVerifier.sol','utf8');
const manifest=JSON.parse(await readFile('public/zk/manifest.json','utf8'));
const sha256=(value)=>createHash('sha256').update(value).digest('hex');
const verificationKey=await readFile(`public/zk/${CIRCUIT_ID}.vkey.json`);
if(manifest.circuitId!==CIRCUIT_ID||manifest.protocol!=='groth16'||manifest.curve!=='bn128'||JSON.stringify(manifest.publicSignals)!==JSON.stringify(['commitment','thresholdMeters','recipient','chainId']))throw new Error('The ZK manifest does not match the browser proof circuit.');
if(manifest.verifierSha256!==sha256(verifier))throw new Error('The fixed Solidity verifier does not match the ZK manifest.');
if(manifest.files?.[`${CIRCUIT_ID}.vkey.json`]!==VERIFICATION_KEY_SHA256||sha256(verificationKey)!==VERIFICATION_KEY_SHA256)throw new Error('The ZK manifest, browser pin and verification key do not match.');
if(!verifier.includes('contract Groth16Verifier')||!verifier.includes('uint[4] calldata _pubSignals'))throw new Error('Expected the fixed four-public-signal distance verifier. Regenerate the ZK assets first.');
// Embed the exact generated verifier in the downloadable source so deployment
// needs one collection source file plus the pinned OpenZeppelin dependency.
const embeddedVerifier=verifier.replace(/^\/\/ SPDX-License-Identifier:.*$/m,'').replace(/^pragma solidity[^;]*;/m,'');
const source=template.replace('import {Groth16Verifier} from "./DistanceVerifier.sol";',embeddedVerifier).replace('__ART_PREFIX__',JSON.stringify(ART_PREFIX)).replace('__ART_SUFFIX__',JSON.stringify(ART_SUFFIX));
await writeFile('contracts/PrivateMiles.sol',source);
const input={language:'Solidity',sources:{'PrivateMiles.sol':{content:source}},settings:{optimizer:{enabled:true,runs:200},evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}};
const output=JSON.parse(solc.compile(JSON.stringify(input),{import:(path)=>{try{return {contents:readFileSync('node_modules/'+path,'utf8')}}catch{return {error:'Missing '+path}}}}));
const errors=(output.errors||[]).filter(e=>e.severity==='error');
if(errors.length)throw new Error(errors.map(e=>e.formattedMessage).join('\n'));
const contract=output.contracts['PrivateMiles.sol'].PrivateMiles;
if(contract.evm.deployedBytecode.object.length/2>24576)throw new Error('PrivateMiles exceeds the EVM contract-size limit.');
await mkdir('public/nft',{recursive:true});
await writeFile('public/nft/PrivateMiles.json',JSON.stringify({name:'PrivateMiles',compiler:solc.version(),evmVersion:'cancun',abi:contract.abi,bytecode:'0x'+contract.evm.bytecode.object,runtimeBytecode:'0x'+contract.evm.deployedBytecode.object},null,2)+'\n');
console.log('Compiled PrivateMiles: '+contract.evm.bytecode.object.length/2+' deployment bytes, '+contract.evm.deployedBytecode.object.length/2+' runtime bytes');
