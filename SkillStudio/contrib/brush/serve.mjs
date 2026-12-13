import {build} from 'esbuild'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const root=new URL('./',import.meta.url)
const scripts=new Map()
for(const name of ['draw','preview']){
 const bundle=await build({entryPoints:[new URL(name+'.ts',root).pathname.replace(/^\/(\w:)/,'$1')],bundle:true,write:false,format:'esm'})
 scripts.set('/'+name+'.js',bundle.outputFiles[0].contents)
}
createServer(async(req,res)=>{
 if(scripts.has(req.url)){res.setHeader('Content-Type','text/javascript');res.end(scripts.get(req.url))}
 else if(['/astral.glb','/ember.glb'].includes(req.url)){res.end(await readFile(new URL('../../public/actors'+req.url,root)))}
 else if(req.url==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end(await readFile(new URL('preview.html',root)))}
 else if(req.url==='/draw'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end(await readFile(new URL('draw.html',root)))}
 else {res.statusCode=404;res.end()}
}).listen(49164,'127.0.0.1',()=>console.log('http://127.0.0.1:49164'))
