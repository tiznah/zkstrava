import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {JsonRpcProvider,Contract,Interface,ZeroAddress,sha256,toUtf8Bytes} from 'ethers';
import * as snarkjs from 'snarkjs';
import {achievementSvg,kilometerLabel} from '../src/art.js';
import {NETWORKS,explorerTransaction} from '../src/networks.js';
import {connectWallet,ensureNetwork,estimateCollection,deployCollection,estimateMint,mintAchievement} from '../src/nft.js';
import {createShareBundle} from '../src/share-bundle.js';
import {CIRCUIT_ID} from '../src/proof.js';
const artifact=JSON.parse(await readFile('public/nft/PrivateMiles.json','utf8'));
const originalFetch=globalThis.fetch,originalRuntime=globalThis.snarkjs;
globalThis.fetch=async(url)=>{assert.equal(url,`./zk/${CIRCUIT_ID}.vkey.json`);return new Response(await readFile(resolve('public',url)));};
globalThis.snarkjs={groth16:{verify:snarkjs.groth16.verify,fullProve:(input,wasm,zkey)=>snarkjs.groth16.fullProve(input,resolve('public',wasm),resolve('public',zkey),undefined,undefined,{singleThread:true})}};
after(async()=>{globalThis.fetch=originalFetch;globalThis.snarkjs=originalRuntime;await globalThis.curve_bn128?.terminate();});
const digest=(label)=>sha256(toUtf8Bytes(label));
function mintArgs(bundle,publicDigest=digest('PUBLIC SYNTHETIC MILESTONE ONLY')){
 const p=bundle.proof.proof;
 return [bundle.certificate.thresholdMeters,publicDigest,p.pi_a.slice(0,2),p.pi_b.slice(0,2).map(([x,y])=>[y,x]),p.pi_c.slice(0,2),[...bundle.proof.publicSignals]];
}
test('Robinhood configuration and original vector artwork expose only the public goal',()=>{
 assert.equal(BigInt(NETWORKS.testnet.chainId),46630n);assert.equal(BigInt(NETWORKS.mainnet.chainId),4663n);
 assert.equal(NETWORKS.mainnet.nativeCurrency.symbol,'ETH');assert.match(explorerTransaction('mainnet','0x'+'a'.repeat(64)),/^https:\/\/robinhoodchain.blockscout.com\/tx\//);
 assert.equal(kilometerLabel(21098),'21.098');assert.equal(kilometerLabel(5001),'5.001');assert.equal(kilometerLabel(5010),'5.01');assert.throws(()=>achievementSvg(-1));
 const svg=achievementSvg(5000);assert.ok(svg.includes('SOULBOUND'));assert.ok(svg.includes('PRIVATE MILES / RUN'));assert.ok(svg.includes('NO GPS ONCHAIN'));assert.ok(!svg.includes('<script'));assert.ok(!svg.includes('http',svg.indexOf('xmlns=')+40));
});
test('direct contract calls require a wallet-bound valid ZK proof and preserve ERC-5192 across many runs',async(t)=>{
 let anvil;try{anvil=execFileSync('which',['anvil'],{encoding:'utf8'}).trim();}catch{t.skip('Install Foundry/anvil for the local-chain test.');return;}
 const port=18547;
 const process=spawn(anvil,['--host','127.0.0.1','--port',String(port),'--chain-id','46630','--accounts','2','--silent'],{stdio:['ignore','ignore','pipe']});
 let stderr='';process.stderr.on('data',x=>stderr+=x);
 const provider=new JsonRpcProvider(`http://127.0.0.1:${port}`,46630,{staticNetwork:true});
 try{
  let ready=false;for(let n=0;n<40;n++){if(process.exitCode!==null)throw new Error(stderr||'Anvil exited');try{await provider.getBlockNumber();ready=true;break;}catch{await new Promise(r=>setTimeout(r,50));}}assert.ok(ready,'Local Anvil must be ready');
  const signer=await provider.getSigner(0),other=await provider.getSigner(1);const address=await signer.getAddress(),otherAddress=await other.getAddress();
  const eip={request:({method,params})=>provider.send(method==='eth_requestAccounts'?'eth_accounts':method,params||[])};
  const deploymentEstimate=await estimateCollection(eip,'testnet');assert.ok(BigInt(deploymentEstimate.gas)>0n);
  let deploymentSubmitted;const deployment=await deployCollection(eip,'testnet',hash=>deploymentSubmitted=hash);
  assert.equal(deployment.hash,deploymentSubmitted);const contract=new Contract(deployment.address,artifact.abi,signer);
  assert.equal((await provider.getCode(await contract.getAddress())).toLowerCase(),artifact.runtimeBytecode.toLowerCase());
  assert.ok((artifact.runtimeBytecode.length-2)/2<24576);
  const bundle=await createShareBundle(22000,21098,address,46630),args=mintArgs(bundle);
  // Browser verification is not the gate: these all call the contract directly.
  const oldMint=new Interface(['function mint(uint32,bytes32)']);
  await assert.rejects(provider.call({from:address,to:deployment.address,data:oldMint.encodeFunctionData('mint',[21098,args[1]])}));
  const zeros=[21098,digest('ZERO PROOF'),['0','0'],[['0','0'],['0','0']],['0','0'],[bundle.proof.commitment,'21098',BigInt(address).toString(),'46630']];
  await assert.rejects(contract.mint.staticCall(...zeros));
  const altered=structuredClone(args);altered[2][0]=(BigInt(altered[2][0])+1n).toString();await assert.rejects(contract.mint.staticCall(...altered));
  const swapped=structuredClone(args);[swapped[5][0],swapped[5][1]]=[swapped[5][1],swapped[5][0]];await assert.rejects(contract.mint.staticCall(...swapped));
  const alteredGoal=structuredClone(args);alteredGoal[0]=5000;alteredGoal[5][1]='5000';await assert.rejects(contract.mint.staticCall(...alteredGoal));
  const alteredCommitment=structuredClone(args);alteredCommitment[5][0]=(BigInt(alteredCommitment[5][0])+1n).toString();await assert.rejects(contract.mint.staticCall(...alteredCommitment));
  const outOfField=structuredClone(args);outOfField[5][0]='21888242871839275222246405745257275088548364400416034343698204186575808495617';await assert.rejects(contract.mint.staticCall(...outOfField));
  await assert.rejects(contract.connect(other).mint.staticCall(...args));
  const changedRecipient=structuredClone(args);changedRecipient[5][2]=BigInt(otherAddress).toString();await assert.rejects(contract.connect(other).mint.staticCall(...changedRecipient));
  const foreignChain=await createShareBundle(22000,21098,address,4663);await assert.rejects(contract.mint.staticCall(...mintArgs(foreignChain,digest('FOREIGN CHAIN'))));
  const changedChain=structuredClone(args);changedChain[5][3]='4663';await assert.rejects(contract.mint.staticCall(...changedChain));
  assert.equal(await contract.nextTokenId(),1n);assert.equal(await contract.usedCommitments(bundle.proof.commitment),false);
  const tx=await contract.mint(...args);const receipt=await tx.wait();assert.equal(await contract.ownerOf(1),address);assert.equal((await contract.milestones(1)).thresholdMeters,21098n);assert.equal((await contract.milestones(1)).commitment,BigInt(bundle.proof.commitment));
  assert.equal(await contract.usedCommitments(bundle.proof.commitment),true);
  const events=receipt.logs.map(log=>{try{return contract.interface.parseLog(log);}catch{return null;}}).filter(Boolean);
  assert.equal(events.find(event=>event.name==='Locked')?.args.tokenId,1n);
  const mintedEvent=events.find(event=>event.name==='MilestoneMinted');assert.equal(mintedEvent.args.holder,address);assert.equal(mintedEvent.args.thresholdMeters,21098n);assert.equal(mintedEvent.args.publicDigest,args[1]);assert.equal(mintedEvent.args.commitment,BigInt(bundle.proof.commitment));
  assert.equal(await contract.supportsInterface('0xb45a3c0e'),true);assert.equal(await contract.supportsInterface('0x80ac58cd'),true);assert.equal(await contract.supportsInterface('0x5b5e139f'),true);assert.equal(await contract.supportsInterface('0xffffffff'),false);
  assert.equal(await contract.locked(1),true);await assert.rejects(contract.locked(999));
  const uri=await contract.tokenURI(1);assert.ok(uri.startsWith('data:application/json;base64,'));const metadata=JSON.parse(Buffer.from(uri.split(',')[1],'base64').toString());
  assert.equal(metadata.name,'Private Run #1 / 21.098 km');assert.equal(metadata.public_certificate_sha256,args[1]);assert.equal(metadata.distance_commitment,bundle.proof.commitment);assert.equal(Buffer.from(metadata.image.split(',')[1],'base64').toString(),achievementSvg(21098));
  assert.ok(metadata.description.includes('does not authenticate'));assert.ok(metadata.description.includes('bound to that wallet'));assert.equal(metadata.attributes[1].value,'ZK distance verified');assert.equal(metadata.attributes[2].value,'None');assert.equal(metadata.attributes[3].value,'Soulbound');
  await assert.rejects(contract.mint.staticCall(...args));
  await assert.rejects(contract.mint.staticCall(...mintArgs(bundle,digest('REPLAY WITH A DIFFERENT ENVELOPE'))),error=>error.revert?.name==='CommitmentAlreadyUsed');
  for(const [goal,hash] of [[0,digest('zero')],[1000001,digest('large')],[5000,'0x'+'0'.repeat(64)]]){const invalid=structuredClone(args);invalid[0]=goal;invalid[1]=hash;await assert.rejects(contract.mint.staticCall(...invalid));}
  await assert.rejects(contract.mint.staticCall(...args,{value:1}));await assert.rejects(contract.tokenURI(999));
  const soulboundError=error=>error.revert?.name==='Soulbound';
  for(const caller of [contract,contract.connect(other)]){
   await assert.rejects(caller.transferFrom.staticCall(address,otherAddress,1),soulboundError);
   await assert.rejects(caller['safeTransferFrom(address,address,uint256)'].staticCall(address,otherAddress,1),soulboundError);
   await assert.rejects(caller['safeTransferFrom(address,address,uint256,bytes)'].staticCall(address,otherAddress,1,'0x1234'),soulboundError);
   await assert.rejects(caller.approve.staticCall(otherAddress,1),soulboundError);await assert.rejects(caller.approve.staticCall(ZeroAddress,1),soulboundError);
   await assert.rejects(caller.setApprovalForAll.staticCall(otherAddress,true),soulboundError);await assert.rejects(caller.setApprovalForAll.staticCall(otherAddress,false),soulboundError);
  }
  await assert.rejects(contract.transferFrom.staticCall(address,ZeroAddress,1),soulboundError);
  assert.equal(await contract.ownerOf(1),address);assert.equal(await contract.tokenURI(1),uri);assert.equal(await contract.getApproved(1),ZeroAddress);assert.equal(await contract.isApprovedForAll(address,otherAddress),false);
  assert.deepEqual(artifact.abi.find(item=>item.name==='mint').inputs.map(input=>input.name),['thresholdMeters','publicDigest','a','b','c','publicSignals']);
  for(const name of ['burn','unlock','transferOwnership','mintTo'])assert.ok(!artifact.abi.some(item=>item.name===name));
  // Distinct private commitments allow several runs by one wallet and many users.
  const second=await createShareBundle(6400,5000,address,46630),third=await createShareBundle(43000,42195,otherAddress,46630);
  await (await contract.mint(...mintArgs(second,digest('SECOND PUBLIC RUN')))).wait();
  await (await contract.connect(other).mint(...mintArgs(third,digest('OTHER RUNNER PUBLIC RUN')))).wait();
  assert.equal(await contract.ownerOf(2),address);assert.equal(await contract.ownerOf(3),otherAddress);assert.equal(await contract.balanceOf(address),2n);assert.equal(await contract.balanceOf(otherAddress),1n);
  const secondMetadata=JSON.parse(Buffer.from((await contract.tokenURI(2)).split(',')[1],'base64').toString());
  const thirdMetadata=JSON.parse(Buffer.from((await contract.tokenURI(3)).split(',')[1],'base64').toString());
  assert.equal(secondMetadata.name,'Private Run #2 / 5 km');assert.equal(thirdMetadata.name,'Private Run #3 / 42.195 km');assert.equal(secondMetadata.attributes[0].value,5000);assert.equal(thirdMetadata.attributes[0].value,42195);
  assert.equal(Buffer.from(secondMetadata.image.split(',')[1],'base64').toString(),achievementSvg(5000));assert.notEqual(secondMetadata.image,metadata.image);
  assert.equal(await contract.locked(2),true);assert.equal(await contract.locked(3),true);
  assert.equal(await connectWallet(eip),address);await ensureNetwork(eip,'testnet');
  const publicBundle=await createShareBundle(6400,5000,address,46630);
  await assert.rejects(estimateMint(eip,'mainnet',await contract.getAddress(),publicBundle),/different network|Switch your wallet/);
  await assert.rejects(estimateMint(eip,'testnet',address,publicBundle),/does not contain/);
  await assert.rejects(estimateMint(eip,'testnet',deployment.address,third),/wallet named in this proof/);
  await assert.rejects(mintAchievement(eip,'testnet',await contract.getAddress(),{...publicBundle,gps:'private'}),/invalid/i);
  await assert.rejects(mintAchievement(eip,'testnet',await contract.getAddress(),{...publicBundle,proof:null}),/invalid/i);
  const estimate=await estimateMint(eip,'testnet',await contract.getAddress(),publicBundle);assert.ok(BigInt(estimate.gas)>0n);
  let submitted;const minted=await mintAchievement(eip,'testnet',await contract.getAddress(),publicBundle,hash=>submitted=hash);
  assert.equal(minted.hash,submitted);assert.equal(minted.tokenId,'4');assert.equal(await contract.ownerOf(4),address);assert.equal(await contract.locked(4),true);
  await assert.rejects(estimateMint(eip,'testnet',await contract.getAddress(),publicBundle));
  assert.equal(await contract.nextTokenId(),5n);
 }finally{provider.destroy();if(process.exitCode===null){const exited=once(process,'exit');process.kill('SIGTERM');await exited;}}
});
