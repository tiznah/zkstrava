import {parseRunFit,parseRunXml,MAX_FILE_BYTES} from './import-run.js';
import {generateRecoveryKey,encryptActivityWithKey,decryptActivityWithKey,MAX_KEY_VAULT_JSON_BYTES} from './vault.js';
import {createShareBundle} from './share-bundle.js';
import {networkConfig} from './networks.js';
import {achievementSvg,kilometerLabel} from './art.js';
import {saveFile} from './download.js';
import sample from '../public/sample-run.tcx';
const $=s=>document.querySelector(s);
let run=null,vault=null,recoveryKey='',bundle=null,busy=false,artUrl;
function setStatus(message,error=false){$('#local-status').textContent=message;$('#local-status').classList.toggle('error',error);}
function goal(){const n=Number($('#goal').value)*1000;return Number.isFinite(n)&&n>=1&&n<=1e6&&Math.abs(n-Math.round(n))<1e-7?Math.round(n):null;}
function recipient(){const address=$('#mint-wallet').value.trim();return /^0x[0-9a-fA-F]{40}$/.test(address)&&!/^0x0{40}$/.test(address)?address.toLowerCase():null;}
function chainId(){return Number(BigInt(networkConfig($('#proof-network').value).chainId));}
function showArt(){const meters=goal()||5000;if(artUrl)URL.revokeObjectURL(artUrl);artUrl=URL.createObjectURL(new Blob([achievementSvg(meters)],{type:'image/svg+xml'}));$('#local-art').src=artUrl;$('#local-art-description').textContent=`At least ${kilometerLabel(meters)} km`;$('#local-art-state').textContent=bundle?'READY TO SHARE':'PREVIEW';}
function update(){
 const eligible=!!(run&&vault&&goal()&&recipient()&&run.distanceMeters>=goal());
 $('#create-milestone').disabled=busy||!eligible;$('#save-vault').disabled=busy||!vault;$('#save-key').disabled=busy||!recoveryKey;$('#show-key').disabled=busy||!recoveryKey;
 $('#save-milestone').disabled=busy||!bundle;$('#save-local-art').disabled=busy||!bundle;
 for(const id of ['activity-file','sample-local','goal','mint-wallet','proof-network','restore','restore-file','restore-key','clear-local'])$('#'+id).disabled=busy;
 $('#encrypted-state').textContent=vault?'ENCRYPTED':'WAITING';
 if(!busy){if(!run)setStatus('Encrypt an activity to begin.');else if(!goal())setStatus('Choose a goal from 0.001 to 1,000 km, in whole meters.',true);else if(run.distanceMeters<goal())setStatus('This activity does not reach the goal. Choose a shorter distance.',true);else if(!recipient())setStatus('Paste the public wallet address that will receive this run NFT. Never enter a private key.',true);else if(bundle)setStatus('Distance proof created and verified locally. Only the chosen wallet can mint it on the selected network.');else setStatus('Activity encrypted. Your private distance meets this goal. A valid proof is required for minting.');}
}
function resetPublic(){bundle=null;showArt();update();}
function parseBytes(bytes,name){const ext=name.split('.').at(-1).toUpperCase();if(ext==='FIT')return parseRunFit(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));if(ext==='TCX'||ext==='GPX')return parseRunXml(new TextDecoder().decode(bytes),ext);throw new Error('Choose one FIT, TCX, or GPX activity.');}
function adopt(parsed,encrypted,key,name){run=parsed;vault=encrypted;recoveryKey=key;bundle=null;$('#recovery-key').value=key;$('#recovery-key').type='password';$('#show-key').textContent='Show key';$('#local-summary').textContent=`${name} · ${kilometerLabel(parsed.distanceMeters)} km · ${parsed.format}. Only visible on this machine. Origin unverified.`;}
async function importActivity(file){
 if(busy||!file)return;
 if(!file.size||file.size>MAX_FILE_BYTES){setStatus('Choose an activity between 1 byte and 20 MiB.',true);return;}
 if(!/\.(fit|tcx|gpx)$/i.test(file.name)){setStatus('Choose a FIT, TCX, or GPX activity.',true);return;}
 busy=true;run=null;vault=null;recoveryKey='';bundle=null;$('#recovery-key').value='';$('#local-summary').textContent='Encrypting selected activity locally…';update();setStatus('Encrypting with a fresh 256-bit recovery key…');
 let bytes;
 try{
  bytes=new Uint8Array(await file.arrayBuffer());const key=generateRecoveryKey();const encrypted=await encryptActivityWithKey(bytes,key,file.name);
  const parsed=parseBytes(bytes,file.name);adopt(parsed,encrypted,key,file.name);busy=false;showArt();update();
 }catch(error){busy=false;update();$('#local-summary').textContent='No valid activity selected.';setStatus(error.message,true);}
 finally{bytes?.fill(0);$('#activity-file').value='';}
}
$('#activity-file').addEventListener('change',e=>importActivity(e.target.files[0]));
$('#sample-local').addEventListener('click',()=>importActivity(new File([sample],'Synthetic sample.tcx',{type:'application/xml'})));
$('#goal').addEventListener('input',resetPublic);$('#mint-wallet').addEventListener('input',resetPublic);$('#proof-network').addEventListener('change',resetPublic);
$('#create-milestone').addEventListener('click',async()=>{
 if(busy||!run||!vault||!goal()||!recipient()||run.distanceMeters<goal())return;
 busy=true;bundle=null;update();setStatus('Creating and checking your wallet-bound proof on this device. No transaction fees.');
 try{bundle=await createShareBundle(run.distanceMeters,goal(),recipient(),chainId());busy=false;showArt();update();}catch(error){busy=false;update();setStatus(error.message,true);}
});
$('#save-vault').addEventListener('click',()=>{if(vault)saveFile('private-activity.zkvault.json',JSON.stringify(vault));});
$('#save-key').addEventListener('click',()=>{if(recoveryKey)saveFile('zkstrava-recovery-key.txt',`zkStrava private activity recovery key\n\n${recoveryKey}\n\nKeep this key private and separate from the encrypted archive. Anyone with both can decrypt it. This key is not needed to share or mint your public milestone.\n`,'text/plain');});
$('#show-key').addEventListener('click',()=>{$('#recovery-key').type=$('#recovery-key').type==='password'?'text':'password';$('#show-key').textContent=$('#recovery-key').type==='password'?'Show key':'Hide key';});
$('#save-milestone').addEventListener('click',()=>{if(bundle)saveFile(`zkstrava-${bundle.certificate.thresholdMeters}m.milestone.json`,JSON.stringify(bundle,null,2));});
$('#save-local-art').addEventListener('click',()=>{if(bundle)saveFile('private-miles.svg',achievementSvg(bundle.certificate.thresholdMeters),'image/svg+xml');});
$('#restore').addEventListener('click',async()=>{
 if(busy)return;const file=$('#restore-file').files[0],key=$('#restore-key').value.trim();if(!file){$('#restore-status').textContent='Choose an encrypted activity archive.';return;}
 if(file.size>MAX_KEY_VAULT_JSON_BYTES){$('#restore-status').textContent='The archive exceeds the supported file size.';return;}
 busy=true;update();$('#restore-status').textContent='Decrypting only on this device…';let restored;
 try{const encrypted=JSON.parse(await file.text());restored=await decryptActivityWithKey(encrypted,key);const parsed=parseBytes(restored.bytes,restored.name);adopt(parsed,encrypted,key,restored.name);$('#restore-key').value='';$('#restore-file').value='';$('#restore-status').textContent='Activity restored locally. No plaintext file was saved.';busy=false;showArt();update();}
 catch(error){busy=false;update();$('#restore-status').textContent=error instanceof SyntaxError?'Invalid encrypted archive JSON.':error.message;}
 finally{restored?.bytes.fill(0);}
});
$('#clear-local').addEventListener('click',()=>{
 if(busy)return;run=null;vault=null;recoveryKey='';bundle=null;$('#recovery-key').value='';$('#recovery-key').type='password';$('#show-key').textContent='Show key';$('#restore-key').value='';$('#restore-file').value='';$('#activity-file').value='';$('#local-summary').textContent='Session cleared. Files you saved remain on your machine.';$('#restore-status').textContent='Restoration stays on this machine.';showArt();update();
});
showArt();update();
