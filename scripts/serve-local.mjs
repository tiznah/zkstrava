import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,dirname,join,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const base=dirname(fileURLToPath(import.meta.url));
const root=existsSync(join(base,'index.html'))?base:resolve(base,'../local-dist');
const port=Number(process.env.ZKSTRAVA_PORT||4174),bind=process.env.ZKSTRAVA_BIND||'127.0.0.1';
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Use a local port between 1024 and 65535.');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.wasm':'application/wasm','.zkey':'application/octet-stream','.md':'text/plain; charset=utf-8'};
const server=createServer(async(req,res)=>{
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
 if(!new Set([`127.0.0.1:${port}`,`localhost:${port}`,`[::1]:${port}`]).has(req.headers.host)){res.writeHead(403);res.end('Use localhost or 127.0.0.1 to open the local vault.');return;}
 try{const requested=decodeURIComponent(new URL(req.url,'http://localhost').pathname);const file=resolve(root,'.'+(requested==='/'?'/index.html':requested));if(!file.startsWith(root+sep)||(await stat(file)).isDirectory())throw Error();res.writeHead(200,{'content-type':mime[extname(file)]||'application/octet-stream','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','permissions-policy':'geolocation=(), camera=(), microphone=()'});res.end(req.method==='HEAD'?undefined:await readFile(file));}catch{res.writeHead(404);res.end('Not found');}
});
server.listen(port,bind,()=>console.log(`Local vault: http://127.0.0.1:${port}\nAll files stay in your browser. Stop with Control-C.`));
