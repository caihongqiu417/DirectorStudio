import {build} from 'esbuild'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
const files=new Map([['/','preview.html'],['/draw','draw.html'],['/actors/ranger.glb','../../public/actors/ranger.glb'],['/runtime.wasm','../../public/runtime.wasm'],
  ['/actors/astral.glb','../../public/actors/astral.glb'],['/actors/ember.glb','../../public/actors/ember.glb']])
export async function serve(){
  const {outputFiles}=await build({
    entryPoints:['preview','draw'].map(n=>fileURLToPath(new URL(n+'.ts',import.meta.url))),outdir:fileURLToPath(new URL('.',import.meta.url)),write:false,bundle:true,
    target:'es2022',format:'esm',platform:'browser'
  })
  const server=createServer(async(req,res)=>{
    const url=req.url.split('?')[0]
    const path=files.get(url)
    try{
      res.setHeader('Cache-Control','no-store')
      if(url==='/preview.js'||url==='/draw.js'){res.setHeader('Content-Type','text/javascript');res.end(outputFiles.find(o=>o.path.endsWith(url.slice(1))).contents)}
      else if(path){
        res.setHeader('Content-Type',path.endsWith('.html')?'text/html; charset=utf-8':url.endsWith('wasm')?'application/wasm':'model/gltf-binary')
        res.end(await readFile(new URL(path,import.meta.url)))
      }else{res.writeHead(404).end()}
    }catch{res.writeHead(500).end()}
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(49334,'127.0.0.1',resolve))
  return server
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  await serve()
  console.log('http://127.0.0.1:49334/')
}
