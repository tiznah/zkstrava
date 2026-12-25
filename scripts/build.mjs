import {build} from 'esbuild';
import {cp,mkdir,rm,readFile,writeFile} from 'node:fs/promises';
import {zipDirectory} from './zip.mjs';
import './compile-nft.mjs';
import {CIRCUIT_ID} from '../src/proof.js';
const common={bundle:true,minify:true,platform:'browser',target:['es2022'],sourcemap:false,loader:{'.tcx':'text'}};
for(const folder of ['dist','local-dist']){
 await rm(folder,{recursive:true,force:true});await mkdir(folder+'/vendor',{recursive:true});
 await cp('public/favicon.svg',folder+'/favicon.svg');await cp('src/studio.css',folder+'/studio.css');
 await cp('node_modules/snarkjs/build/snarkjs.min.js',folder+'/vendor/snarkjs.min.js');
 await cp('public/licenses',folder+'/licenses',{recursive:true});
}
await cp('index.html','dist/index.html');await cp('collection-setup.html','dist/collection-setup.html');await cp('local.html','local-dist/index.html');
await cp('public/zk','local-dist/zk',{recursive:true});await mkdir('dist/zk',{recursive:true});
await cp(`public/zk/${CIRCUIT_ID}.vkey.json`,`dist/zk/${CIRCUIT_ID}.vkey.json`);
await cp('scripts/serve-local.mjs','local-dist/start-local.mjs');
await cp('LOCAL_APP.md','local-dist/START_HERE.md');await cp('PRIVACY.md','local-dist/PRIVACY.md');
const share=await build({...common,entryPoints:['src/share-app.js'],outfile:'dist/share-app.js',metafile:true});
const setup=await build({...common,entryPoints:['src/collection-setup.js'],outfile:'dist/collection-setup.js',metafile:true});
if(Object.keys(setup.metafile.inputs).some(p=>/import-run|vault\.js|fit-file-parser/.test(p)))throw new Error('Private-data code leaked into operator setup.');
if(Object.keys(share.metafile.inputs).some(p=>/import-run|vault\.js|fit-file-parser/.test(p)))throw new Error('Private-data code leaked into hosted bundle.');
const local=await build({...common,entryPoints:['src/local-app.js'],outfile:'local-dist/local-app.js',metafile:true});
if(Object.keys(local.metafile.inputs).some(p=>/ethers|src\/nft\.js/.test(p)))throw new Error('Wallet code leaked into local vault.');
await mkdir('dist/downloads',{recursive:true});
await writeFile('dist/downloads/zkstrava-local.zip',await zipDirectory('local-dist','zkstrava-local/'));
const exclude=new Set(['node_modules','.git','.openai','work','dist','local-dist','swarm-dist']);
await writeFile('dist/downloads/zkstrava-source.zip',await zipDirectory('.','zkstrava/',(p)=>!p.split(/[\\/]/).some(part=>exclude.has(part))&&!p.endsWith('.DS_Store')));
console.log('Built public-only dist/, private local-dist/, and self-host downloads. Privacy bundle boundaries checked.');
