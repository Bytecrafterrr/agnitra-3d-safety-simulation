import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)));
const port = Number(process.env.AGNITRA_PORT || 5173);
const importMap = `<link rel="stylesheet" href="/src/style.css"><script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.181.2/build/three.module.js","three/examples/jsm/":"https://cdn.jsdelivr.net/npm/three@0.181.2/examples/jsm/"}}</script>`;
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml' };

const server=createServer(async(req,res)=>{
  try {
    const pathname=decodeURIComponent(new URL(req.url,`http://127.0.0.1:${port}`).pathname);
    const file=resolve(root,`.${pathname==='/'?'/index.html':pathname}`);
    if(file!==root&&!file.startsWith(`${root}${sep}`)){res.writeHead(403);res.end('Forbidden');return;}
    let body=await readFile(file);
    if(pathname==='/')body=Buffer.from(body.toString('utf8').replace('</head>',`${importMap}</head>`));
    if(pathname==='/src/main.js')body=Buffer.from(body.toString('utf8').replace(/^import '\.\/style\.css';\s*/m,''));
    res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(body);
  } catch {res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('Not found');}
});
server.on('error',(error)=>{process.stderr.write(`Could not start AGNITRA preview: ${error.message}\n`);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>{
  const url=`http://127.0.0.1:${port}/`;
  process.stdout.write(`AGNITRA is ready at ${url}\nKeep this window open while using the preview. Press Ctrl+C to stop it.\n`);
  if(process.platform==='win32'&&process.env.AGNITRA_NO_OPEN!=='1')spawn('cmd.exe',['/c','start','',url],{detached:true,stdio:'ignore',windowsHide:true}).unref();
});
