import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,copyFile,symlink,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn,execFile,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {createServer} from 'node:http';
import {JsonRpcProvider,ContractFactory} from 'ethers';
import {createDeploymentRecord} from '../src/deployment-record.js';
const execute=promisify(execFile);
test('shared activation validates real receipts in an isolated project and never changes production configuration',async t=>{
 let anvil;try{anvil=execFileSync('which',['anvil'],{encoding:'utf8'}).trim();}catch{t.skip('Install Anvil for activation integration tests.');return;}
 const root=await mkdtemp(join(tmpdir(),'zkstrava-activation-'));
 const configFile=join(root,'public/nft/shared-collection.json');
 const production=await readFile('public/nft/shared-collection.json','utf8');
 const empty={schema:'zkstrava-shared-collection/v1',collections:{testnet:{chainId:46630,address:null,deploymentTransaction:null},mainnet:{chainId:4663,address:null,deploymentTransaction:null}}};
 await Promise.all(['scripts','src','public/nft'].map(p=>mkdir(join(root,p),{recursive:true})));
 for(const file of ['scripts/configure-shared-collection.mjs','src/shared-collection.js','src/networks.js','src/deployment-record.js','public/nft/PrivateMiles.json'])await copyFile(file,join(root,file));
 await writeFile(join(root,'package.json'),'{"type":"module"}');await symlink(resolve('node_modules'),join(root,'node_modules'),'dir');
 const reset=()=>writeFile(configFile,JSON.stringify(empty));await reset();
 const chain=spawn(anvil,['--host','127.0.0.1','--port','18548','--chain-id','46630','--silent'],{stdio:['ignore','ignore','pipe']});
 let chainError='';chain.stderr.on('data',x=>chainError+=x);
 const rpc='http://127.0.0.1:18548',provider=new JsonRpcProvider(rpc,46630,{staticNetwork:true});
 let wrongChain;
 async function run(record,flags=[],url=rpc){const recordFile=join(root,'deployment.json');await writeFile(recordFile,JSON.stringify(record));return execute(process.execPath,[join(root,'scripts/configure-shared-collection.mjs'),'--deployment',recordFile,'--rpc',url,...flags],{cwd:root,timeout:20000});}
 try{
  let ready=false;for(let n=0;n<40;n++){if(chain.exitCode!==null)throw Error(chainError||'Anvil failed');try{await provider.getBlockNumber();ready=true;break;}catch{await new Promise(r=>setTimeout(r,50));}}assert.ok(ready);
  const artifact=JSON.parse(await readFile('public/nft/PrivateMiles.json','utf8'));const signer=await provider.getSigner(0);const factory=new ContractFactory(artifact.abi,artifact.bytecode,signer);
  const first=await factory.deploy();await first.waitForDeployment();const firstAddress=await first.getAddress();const record=createDeploymentRecord('testnet',firstAddress,first.deploymentTransaction().hash);
  await t.test('only a confirmed matching soulbound deployment activates one chain',async()=>{const result=await run(record);assert.match(result.stdout,/Verified shared soulbound collection/);const next=JSON.parse(await readFile(configFile,'utf8'));assert.equal(next.collections.testnet.address,firstAddress);assert.equal(next.collections.testnet.deploymentTransaction,record.transactionHash);assert.equal(next.collections.mainnet.address,null);});
  await t.test('wrong network, bytecode, receipt and stale code records leave the configuration unchanged',async()=>{
   await reset();const before=await readFile(configFile,'utf8');
   await assert.rejects(run({...record,runtimeCodeHash:'0x'+'0'.repeat(64)}),/another chain or contract version/);
   await assert.rejects(run(createDeploymentRecord('testnet',await signer.getAddress(),record.transactionHash)),/does not contain/);
   await assert.rejects(run({...record,transactionHash:'0x'+'a'.repeat(64)}),/successful matching collection deployment receipt/);
   wrongChain=createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',()=>{const payload=JSON.parse(body);const response=x=>({jsonrpc:'2.0',id:x.id,result:'0x1237'});res.setHeader('content-type','application/json');res.end(JSON.stringify(Array.isArray(payload)?payload.map(response):response(payload)));});});
   await new Promise(r=>wrongChain.listen(0,'127.0.0.1',r));const port=wrongChain.address().port;
   await assert.rejects(run(record,[],`http://127.0.0.1:${port}`),/RPC chain ID mismatch/);
   assert.equal(await readFile(configFile,'utf8'),before);
  });
  await t.test('replacing an existing shared collection requires the explicit migration flag',async()=>{await run(record);const second=await factory.deploy();await second.waitForDeployment();const secondRecord=createDeploymentRecord('testnet',await second.getAddress(),second.deploymentTransaction().hash);await assert.rejects(run(secondRecord),/already configured/);assert.equal(JSON.parse(await readFile(configFile,'utf8')).collections.testnet.address,firstAddress);await run(secondRecord,['--replace']);assert.equal(JSON.parse(await readFile(configFile,'utf8')).collections.testnet.address,secondRecord.address);});
 }finally{
  provider.destroy();if(wrongChain)await new Promise(r=>wrongChain.close(r));if(chain.exitCode===null){const exited=once(chain,'exit');chain.kill('SIGTERM');await exited;}await rm(root,{recursive:true,force:true});assert.equal(await readFile('public/nft/shared-collection.json','utf8'),production);
 }
});
