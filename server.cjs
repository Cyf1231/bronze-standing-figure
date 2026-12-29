const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const BUILD='quality-20261019-3.0',PREFIX='/interactive-v2/',root=path.join(__dirname,'docs');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.glb':'model/gltf-binary','.wasm':'application/wasm','.jpg':'image/jpeg','.png':'image/png'};
const server=http.createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Bronze-Build',BUILD);
 let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname)}catch{res.writeHead(400).end();return}
 if(pathname==='/__bronze_version'){res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify({build:BUILD,version:'3.0',modes:['自动展陈','自由观察','细节探索'],directory:root}));return}
 if(pathname.startsWith(PREFIX))pathname='/'+pathname.slice(PREFIX.length);
 let p=path.resolve(root,'.'+pathname);if(p!==root&&!p.startsWith(root+path.sep)){res.writeHead(403).end();return}if(p===root)p=path.join(root,'index.html');
 fs.stat(p,(err,st)=>{if(err||!st.isFile()){res.writeHead(404).end('Not found');return}res.writeHead(200,{'Content-Type':mime[path.extname(p)]||'application/octet-stream','Content-Length':st.size});fs.createReadStream(p).pipe(res)})
});
const requestedPort=Number(process.env.BRONZE_PORT||4317);let usedFallback=false;
server.on('error',err=>{if(err.code==='EADDRINUSE'&&!usedFallback){usedFallback=true;console.log('Requested port is busy. Opening this version on a new port.');server.listen(0,'127.0.0.1')}else{console.error(err.message);process.exitCode=1}});
server.once('listening',()=>{const url='http://127.0.0.1:'+server.address().port+PREFIX+'?build='+BUILD;console.log('Bronze point-cloud quality version 3.0');console.log('Project: '+root);console.log('Local: '+url);
 if(process.argv.includes('--open')){const {execFile}=require('node:child_process');execFile('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true},err=>{if(err)console.log('Open the Local URL above in your browser.')})}
});
server.listen(requestedPort,'127.0.0.1');process.on('SIGINT',()=>server.close());module.exports=server;
