import {verifyShareBundle,MAX_SHARE_BYTES} from './share-bundle.js';
import {createCertificate} from './certificate.js';
import {SHARE_SCHEMA} from './share-bundle.js';
import {achievementSvg,kilometerLabel} from './art.js';
import {saveFile} from './download.js';
import {connectWallet,ensureNetwork,estimateSharedMint,mintSharedAchievement} from './nft.js';
import {networkConfig,explorerTransaction} from './networks.js';
import {sharedCollection} from './shared-collection.js';
const $=s=>document.querySelector(s);
let bundle=null,demo=true,artUrl,account=null,busy=false,mintEstimate=null,revision=0;
const provider=()=>window.ethereum;
const network=()=>$('#network').value;
function message(id,text,error=false){$('#'+id).textContent=text;$('#'+id).classList.toggle('error',error);}
function short(address){return address.slice(0,6)+'…'+address.slice(-4);}
function setArt(meters){if(artUrl)URL.revokeObjectURL(artUrl);artUrl=URL.createObjectURL(new Blob([achievementSvg(meters)],{type:'image/svg+xml'}));$('#milestone-art').src=artUrl;$('#art-description').textContent=`${kilometerLabel(meters)} km · ${demo?'sample artwork':'verified distance proof / source unverified'}`;$('#art-state').textContent=demo?'EXAMPLE':bundle?'VERIFIED':'PREVIEW';}
function invalidateEstimates(){mintEstimate=null;$('#transaction').hidden=true;}
function update(){const ready=!!bundle?.proof&&!demo;const collection=sharedCollection(network());const active=!!collection.address;
 const matches=ready&&bundle.proof.chainId===Number(BigInt(networkConfig(network()).chainId))&&account?.toLowerCase()===bundle.proof.recipient;
 $('#shared-collection-state').textContent=active?'Every runner mints through this collection. Each run gets a separate, permanently bound token.':'Awaiting one-time operator activation. Runners will never need to deploy a contract or paste an address.';
 $('#shared-collection-link').hidden=!active;if(active)$('#shared-collection-link').href=networkConfig(network()).blockExplorerUrls[0]+'/address/'+collection.address;
 for(const id of ['share-file','example','network','clear-share'])$('#'+id).disabled=busy;
 $('#connect-wallet').disabled=busy||!active;$('#switch-network').disabled=busy||!account||!active;
 $('#download-svg').disabled=busy||!bundle;$('#download-public').disabled=busy||!ready;
 $('#estimate-mint').disabled=busy||!matches||!active;$('#mint').disabled=busy||!mintEstimate||!matches||!active;
 $('#proof-details').hidden=!ready;if(ready)$('#proof-details').textContent=`Proof for ${bundle.proof.recipient} · chain ${bundle.proof.chainId}. Use this wallet and network to mint.`;
 $('#clear-share').hidden=!bundle;$('#connect-wallet').textContent=account?`Connected: ${short(account)}`:'Connect browser wallet ↗';
}
async function openBundle(file){if(busy||!file)return;const version=++revision;bundle=null;demo=true;invalidateEstimates();update();message('share-status','Checking the public milestone locally…');message('mint-status','A valid wallet-bound distance proof is required before minting.');
 try{if(file.size>MAX_SHARE_BYTES)throw new Error('Only public milestone JSON under 100 KB is accepted. Encrypted GPS archives stay in your local app.');const candidate=JSON.parse(await file.text());if(!(await verifyShareBundle(candidate)))throw new Error('A valid wallet-bound distance proof is required. Re-export older milestones with the latest local app. GPS archives, keys, extra fields and modified claims are rejected.');const proofNetwork=['testnet','mainnet'].find(key=>Number(BigInt(networkConfig(key).chainId))===candidate.proof.chainId);if(!proofNetwork)throw new Error('This proof names an unsupported network. Create a proof for Robinhood mainnet or testnet.');if(version!==revision)return;bundle=JSON.parse(JSON.stringify(candidate));demo=false;$('#network').value=proofNetwork;setArt(bundle.certificate.thresholdMeters);message('share-status','Distance proof and signature checked locally. The contract checks the proof again before minting. Run origin remains unverified.');message('mint-status',sharedCollection(network()).address?'Proof ready. Connect the named wallet and estimate this run’s soulbound mint.':'Proof verified. Shared minting awaits one-time collection activation; your public file and artwork are ready.');update();}
 catch(error){if(version!==revision)return;setArt(5000);message('share-status',error instanceof SyntaxError?'This file is not public milestone JSON.':error.message,true);update();}
 finally{$('#share-file').value='';}
}
$('#share-file').addEventListener('change',e=>openBundle(e.target.files[0]));
$('#example').addEventListener('click',async()=>{if(busy)return;const version=++revision;const certificate=await createCertificate(5000);if(version!==revision||busy)return;bundle={schema:SHARE_SCHEMA,certificate,proof:null};demo=true;invalidateEstimates();setArt(5000);update();message('share-status','Synthetic art preview. Minting and public milestone export are disabled for this example.');message('mint-status','Open a milestone from your local app to enable minting.');});
$('#clear-share').addEventListener('click',()=>{++revision;bundle=null;demo=true;invalidateEstimates();setArt(5000);update();message('share-status','Public milestone cleared.');message('mint-status','Open your milestone to enable minting.');});
$('#download-svg').addEventListener('click',()=>{if(bundle)saveFile(demo?'private-miles-example.svg':'private-miles.svg',achievementSvg(bundle.certificate.thresholdMeters),'image/svg+xml');});
$('#download-public').addEventListener('click',()=>{if(bundle&&!demo)saveFile(`zkstrava-${bundle.certificate.thresholdMeters}m.milestone.json`,JSON.stringify(bundle,null,2));});
async function walletAction(action){if(busy)return;busy=true;update();try{await action();}catch(error){message('mint-status',error.shortMessage||error.message||'The wallet action did not complete.',true);}finally{busy=false;update();}}
$('#connect-wallet').addEventListener('click',()=>walletAction(async()=>{invalidateEstimates();account=await connectWallet(provider());const mismatch=bundle?.proof&&!demo&&account.toLowerCase()!==bundle.proof.recipient;message('wallet-status',mismatch?'This proof belongs to another wallet. Connect the named wallet or create a new local proof.':`Wallet ${short(account)} connected. Switch to ${networkConfig(network()).chainName} before estimating.`,mismatch);}));
$('#switch-network').addEventListener('click',()=>walletAction(async()=>{invalidateEstimates();await ensureNetwork(provider(),network());message('wallet-status',`${short(account)} · ${networkConfig(network()).chainName}`);message('mint-status','Wallet network selected. Estimate costs before requesting a transaction.');}));
$('#network').addEventListener('change',()=>{invalidateEstimates();const mismatch=bundle?.proof&&!demo&&bundle.proof.chainId!==Number(BigInt(networkConfig(network()).chainId));message('mint-status',mismatch?'This proof is bound to another network. Choose its network or create a new proof in the local app.':network()==='mainnet'?'Robinhood mainnet uses real ETH. Proof inputs, NFT metadata and wallet ownership are public. The wallet shows the final fee.':'Testnet uses test ETH. No monetary mint fee is charged by this contract.',mismatch);message('wallet-status',account?'Switch your wallet to the selected network before continuing.':'No wallet connected.');update();});
function feeText(estimate){return estimate.estimatedEth?`${Number(estimate.estimatedEth).toPrecision(4)} ETH estimated fee cap`:`${estimate.gas} gas estimated`;}
function submitted(hash){$('#transaction').href=explorerTransaction(network(),hash);$('#transaction').hidden=false;message('mint-status','Transaction submitted. Waiting for confirmation…');}
$('#estimate-mint').addEventListener('click',()=>walletAction(async()=>{if(!bundle||demo)return;mintEstimate=await estimateSharedMint(provider(),network(),bundle);message('mint-status',`Mint: ${feeText(mintEstimate)}. No app mint fee. Your proof, public goal, randomized commitment and public milestone digest go onchain. Wallet ownership and timing are public. The wallet confirms the final cost.`);}));
$('#mint').addEventListener('click',()=>walletAction(async()=>{if(!mintEstimate||!bundle||demo)return;const current=bundle;const result=await mintSharedAchievement(provider(),network(),current,submitted);invalidateEstimates();submitted(result.hash);message('mint-status',`Minted soulbound run NFT${result.tokenId?' #'+result.tokenId:''}. Your GPS, ciphertext and recovery key were never included.`);}));
if(provider()?.on){provider().on('accountsChanged',accounts=>{account=accounts?.[0]||null;invalidateEstimates();message('wallet-status',account?`Wallet changed to ${short(account)}. Estimate again.`:'Wallet disconnected.');update();});provider().on('chainChanged',()=>{invalidateEstimates();message('wallet-status','Wallet network changed. Estimates cleared; verify the selected network before continuing.');update();});}
setArt(5000);update();
