// Serve the application's unmodified entry point from an in-memory bundle.
// This separate server supplies no accounts, host bridge or generation API.
import {build} from 'esbuild'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'

const root=fileURLToPath(new URL('../../',import.meta.url))
export const url='http://127.0.0.1:49232/?graph&review'
export async function studio(){
  const {outputFiles}=await build({absWorkingDir:root,entryPoints:['app/index.tsx'],outdir:'memory',
    write:false,minify:true,bundle:true,platform:'browser',format:'esm',target:'es2022',
    jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}})
  const html=await readFile(resolve(root,'app/index.html'))
  const server=createServer(async(req,res)=>{
    const path=req.url.split('?')[0]
    const send=(mime,data)=>{res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store'});res.end(data)}
    try{
      if(path==='/')return send('text/html; charset=utf-8',html)
      if(path==='/api/status')return send('application/json',JSON.stringify({app:'skillstudio',model:null,remote:false,vision:false}))
      if(path==='/main.js'||path==='/main.css'){
        const ext=path.split('.').at(-1)
        return send(ext==='js'?'text/javascript':'text/css',outputFiles.find(f=>f.path.endsWith('.'+ext)).contents)
      }
      if(path==='/runtime.wasm'||/^\/(actors|blocks)\/[a-zA-Z0-9_-]+\.(glb|webp)$/.test(path))
        return send(path.endsWith('wasm')?'application/wasm':path.endsWith('glb')?'model/gltf-binary':'image/webp',await readFile(resolve(root,'public'+path)))
    }catch{}
    res.writeHead(404);res.end()
  })
  await new Promise((done,reject)=>server.once('error',reject).listen(49232,'127.0.0.1',done))
  return server
}
if(resolve(process.argv[1])===resolve(fileURLToPath(import.meta.url))){
  await studio()
  console.log(url)
}
