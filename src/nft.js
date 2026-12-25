import {BrowserProvider,Contract,ContractFactory,getAddress,formatEther} from 'ethers';
import artifact from '../public/nft/PrivateMiles.json' with { type: 'json' };
import {publicBundleDigest} from './share-bundle.js';
import {networkConfig} from './networks.js';
import {requireSharedCollection} from './shared-collection.js';
export const NFT_ARTIFACT=artifact;
function requireProvider(provider){if(!provider?.request)throw new Error('Open this page in a browser with an Ethereum-compatible wallet.');return provider;}
export async function connectWallet(provider){const accounts=await requireProvider(provider).request({method:'eth_requestAccounts'});if(!accounts?.[0])throw new Error('No wallet account selected.');return getAddress(accounts[0]);}
export async function ensureNetwork(provider,key){
 const config=networkConfig(key);requireProvider(provider);
 if(BigInt(await provider.request({method:'eth_chainId'}))===BigInt(config.chainId))return;
 try{await provider.request({method:'wallet_switchEthereumChain',params:[{chainId:config.chainId}]});}
 catch(error){if((error.code??error.data?.originalError?.code)!==4902)throw error;const {key:_,...params}=config;await provider.request({method:'wallet_addEthereumChain',params:[params]});await provider.request({method:'wallet_switchEthereumChain',params:[{chainId:config.chainId}]});}
 if(BigInt(await provider.request({method:'eth_chainId'}))!==BigInt(config.chainId))throw new Error('The wallet did not switch to the selected Robinhood network.');
}
async function signerOnNetwork(provider,key){requireProvider(provider);if(BigInt(await provider.request({method:'eth_chainId'}))!==BigInt(networkConfig(key).chainId))throw new Error('Switch your wallet to the selected Robinhood network first.');const browser=new BrowserProvider(provider,'any');return {browser,signer:await browser.getSigner()};}
async function contractAt(browser,address){const normalized=getAddress(address.trim());const code=await browser.getCode(normalized);if(code.toLowerCase()!==artifact.runtimeBytecode.toLowerCase())throw new Error('This address does not contain this version of the Private Miles contract.');return normalized;}
async function fee(browser,gas){const fees=await browser.getFeeData();const price=fees.maxFeePerGas??fees.gasPrice;return {gas:gas.toString(),estimatedEth:price===null?null:formatEther(gas*price)};}
export async function estimateCollection(provider,key){const {browser,signer}=await signerOnNetwork(provider,key);const factory=new ContractFactory(artifact.abi,artifact.bytecode,signer);const tx=await factory.getDeployTransaction({chainId:BigInt(networkConfig(key).chainId)});return fee(browser,await signer.estimateGas(tx));}
export async function deployCollection(provider,key,onSubmitted=()=>{}){
 const {signer}=await signerOnNetwork(provider,key);
 const factory=new ContractFactory(artifact.abi,artifact.bytecode,signer);
 const contract=await factory.deploy({chainId:BigInt(networkConfig(key).chainId)});const tx=contract.deploymentTransaction();onSubmitted(tx.hash);await contract.waitForDeployment();const address=await contract.getAddress();await contractAt(new BrowserProvider(provider,'any'),address);return {address,hash:tx.hash};
}
async function mintContext(provider,key,address,bundle){
 const snapshot=JSON.parse(JSON.stringify(bundle));const digest=await publicBundleDigest(snapshot);
 if(snapshot.proof.chainId!==Number(BigInt(networkConfig(key).chainId)))throw new Error('This proof belongs to a different network. Select its network or create a new proof in the local app.');
 const {browser,signer}=await signerOnNetwork(provider,key);const holder=await signer.getAddress();
 if(holder.toLowerCase()!==snapshot.proof.recipient)throw new Error('Connect the wallet named in this proof, or create a new proof for your wallet in the local app.');
 const normalized=await contractAt(browser,address);const contract=new Contract(normalized,artifact.abi,signer);
 const p=snapshot.proof.proof;
 // snarkjs serializes Fq2 coefficients in the reverse order from the EVM pairing precompile.
 const args=[snapshot.certificate.thresholdMeters,digest,p.pi_a.slice(0,2),p.pi_b.slice(0,2).map(([x,y])=>[y,x]),p.pi_c.slice(0,2),snapshot.proof.publicSignals];
 return {snapshot,digest,browser,holder,normalized,contract,args};
}
export async function estimateMint(provider,key,address,bundle){
 const {digest,browser,normalized,contract,args}=await mintContext(provider,key,address,bundle);
 const gas=await contract.mint.estimateGas(...args);return {...await fee(browser,gas),digest,address:normalized};
}
export async function mintAchievement(provider,key,address,bundle,onSubmitted=()=>{}){
 const {snapshot,digest,holder,normalized,contract,args}=await mintContext(provider,key,address,bundle);
 const tx=await contract.mint(...args,{chainId:BigInt(networkConfig(key).chainId)});onSubmitted(tx.hash);const receipt=await tx.wait();let tokenId;
 for(const log of receipt.logs){try{if(getAddress(log.address)!==normalized)continue;const event=contract.interface.parseLog(log);if(event?.name==='MilestoneMinted'&&getAddress(event.args.holder)===holder&&event.args.thresholdMeters===BigInt(snapshot.certificate.thresholdMeters)&&event.args.publicDigest.toLowerCase()===digest.toLowerCase()&&event.args.commitment===BigInt(snapshot.proof.commitment))tokenId=event.args.tokenId.toString();}catch{}}
 if(!tokenId)throw new Error('The transaction did not emit the expected run NFT mint event. Check its receipt before retrying.');
 return {hash:receipt.hash,tokenId,address:normalized};
}

// Runner entrypoints always use the one site-pinned address for the selected chain.
export async function estimateSharedMint(provider,key,bundle){return estimateMint(provider,key,requireSharedCollection(key),bundle);}
export async function mintSharedAchievement(provider,key,bundle,onSubmitted=()=>{}){return mintAchievement(provider,key,requireSharedCollection(key),bundle,onSubmitted);}
