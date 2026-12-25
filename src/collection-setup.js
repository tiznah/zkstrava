import {connectWallet,ensureNetwork,estimateCollection,deployCollection} from './nft.js';
import {sharedCollection} from './shared-collection.js';
import {networkConfig,explorerTransaction} from './networks.js';
import {createDeploymentRecord} from './deployment-record.js';
import {saveFile} from './download.js';
const $=selector=>document.querySelector(selector);
const provider=()=>window.ethereum;
const network=()=>$('#setup-network').value;
let account=null,busy=false,estimate=null,record=null;
function status(text,error=false){$('#setup-status').textContent=text;$('#setup-status').classList.toggle('error',error);}
function update(){const current=sharedCollection(network());$('#setup-current').textContent=current.address?`Shared collection active: ${current.address}`:'Shared collection not activated on this network.';$('#setup-network').disabled=busy;$('#setup-connect').disabled=busy;$('#setup-switch').disabled=busy||!account;$('#setup-estimate').disabled=busy||!account||!!current.address||!!record;$('#setup-deploy').disabled=busy||!estimate||!!current.address||!!record;$('#setup-save').disabled=busy||!record;}
async function action(work){if(busy)return;busy=true;update();try{await work();}catch(error){status(error.shortMessage||error.message,true);}finally{busy=false;update();}}
$('#setup-network').addEventListener('change',()=>{estimate=null;record=null;$('#setup-transaction').hidden=true;status('Choose the intended network and switch the wallet before estimating. Mainnet uses real ETH.');update();});
$('#setup-connect').addEventListener('click',()=>action(async()=>{estimate=null;account=await connectWallet(provider());$('#setup-wallet').textContent=`Operator wallet: ${account}. Switch to ${networkConfig(network()).chainName}.`;}));
$('#setup-switch').addEventListener('click',()=>action(async()=>{estimate=null;await ensureNetwork(provider(),network());$('#setup-wallet').textContent=`${account} · ${networkConfig(network()).chainName}`;}));
$('#setup-estimate').addEventListener('click',()=>action(async()=>{estimate=await estimateCollection(provider(),network());status(estimate.estimatedEth?`Estimated deployment fee cap: ${Number(estimate.estimatedEth).toPrecision(4)} ETH. Review the final wallet fee before approving.`:`Estimated deployment gas: ${estimate.gas}. The wallet shows the final network fee.`);}));
$('#setup-deploy').addEventListener('click',()=>action(async()=>{if(!estimate||sharedCollection(network()).address)return;const selected=network();const result=await deployCollection(provider(),selected,hash=>{$('#setup-transaction').href=explorerTransaction(selected,hash);$('#setup-transaction').hidden=false;status('Deployment submitted. Waiting for confirmation and bytecode verification…');});record=createDeploymentRecord(selected,result.address,result.hash);estimate=null;status(`Confirmed shared soulbound collection: ${record.address}. Save the deployment record and activate it in the site configuration.`);}));
$('#setup-save').addEventListener('click',()=>{if(record)saveFile(`zkstrava-${record.network}-shared-deployment.json`,JSON.stringify(record,null,2));});
if(provider()?.on){provider().on('accountsChanged',accounts=>{account=accounts?.[0]||null;estimate=null;$('#setup-wallet').textContent=account?`Operator wallet: ${account}`:'Wallet disconnected.';update();});provider().on('chainChanged',()=>{estimate=null;status('Wallet network changed. Recheck the selected network and estimate again.');update();});}
update();
