import {build} from 'esbuild'
import {createServer} from 'node:http'
import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {basename,join,resolve} from 'node:path'
import {tsImport} from 'tsx/esm/api'

const base=resolve('.')
const types={jpg:'image/jpeg',hdr:'application/octet-stream',glb:'model/gltf-binary',json:'application/json'}
async function staticAsset(url,response){
  let source
  if(url==='/walk-actor.glb')source=join(base,'../SkillStudio/public/actors/ranger.glb')
  if(/^\/data\/(?:textures\/[\w-]+\.jpg|skies\/[\w-]+\.hdr|models\/[\w-]+\.glb)$/.test(url))source=join(base,url.slice(1))
  if(!source)return response.writeHead(404).end()
  try{
    const {size}=await stat(source)
    response.writeHead(200,{'content-type':types[url.split('.').pop()],'content-length':size,
      'cache-control':'private, max-age=60'})
    const stream=createReadStream(source)
    stream.on('error',()=>response.destroy())
    response.on('close',()=>stream.destroy())
    stream.pipe(response)
  }catch{return response.writeHead(404).end()}
}

// In-memory bundle only. Never touches the shared dist or runs model services.
export async function start(){
  const built=await build({
    entryPoints:{play:'app/playability/entry.tsx','play-worker':'app/playability/worker.ts'},
    bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,
    define:{'process.env.NODE_ENV':'"production"'},write:false,outdir:process.env.PLAY_REVIEW||process.env.TEMP,
  })
  const files=new Map(built.outputFiles.map(f=>['/'+basename(f.path),f.contents]))
  const {district}=await tsImport('./district.mjs',import.meta.url)
  files.set('/walk-example.json',Buffer.from(JSON.stringify(await district())))
  files.set('/',Buffer.from(`<!doctype html><html lang="zh-CN"><meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>造境 · 路线检查</title><style>html{background:#0f1c20}</style><link rel="icon" href="data:,">
    <link rel="stylesheet" href="/play.css"><div id="play" data-example="/walk-example.json"></div><script type="module" src="/play.js"></script></html>`))
  const server=createServer((req,res)=>{
    const path=req.url.split('?')[0],source=files.get(path)
    if(!source)return void staticAsset(path,res)
    const mime=path==='/'?'text/html':path.endsWith('.json')?'application/json':path.endsWith('.css')?'text/css':'text/javascript'
    res.writeHead(200,{'content-type':mime+'; charset=utf-8','cache-control':'no-store'}).end(source)
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  return {url:'http://127.0.0.1:'+server.address().port+'/',close:()=>server.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const host=await start()
  console.log(host.url)
}
