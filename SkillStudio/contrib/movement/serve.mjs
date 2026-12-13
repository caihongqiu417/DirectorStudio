import {build} from 'esbuild'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const base=new URL('./',import.meta.url)
const js=await build({entryPoints:[new URL('preview.ts',base).pathname.replace(/^\/(\w:)/,'$1')],bundle:true,write:false,format:'esm'})
createServer(async(req,res)=>{
  const path=req.url
  if(path==='/preview.js'){res.setHeader('Content-Type','text/javascript');return res.end(js.outputFiles[0].contents)}
  const file=path==='/'?'preview.html':['/actors/astral.glb','/actors/ranger.glb'].includes(path)?'../../public'+path:null
  if(!file){res.writeHead(404);return res.end()}
  res.end(await readFile(new URL(file,base)))
}).listen(49165,'127.0.0.1',()=>console.log('http://127.0.0.1:49165'))
