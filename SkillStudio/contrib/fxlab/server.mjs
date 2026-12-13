import {build} from 'esbuild'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
const root=fileURLToPath(new URL('../../',import.meta.url))
export const url='http://127.0.0.1:49232'
export async function serve(){
  const {outputFiles:[js]}=await build({absWorkingDir:root,entryPoints:['contrib/fxlab/preview.ts'],
    bundle:true,platform:'browser',format:'esm',target:'es2022',write:false})
  const html=await readFile(resolve(root,'contrib/fxlab/preview.html'))
  const server=createServer(async(req,res)=>{
    const path=req.url.split('?')[0]
    const send=(mime,data)=>{res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store'});res.end(data)}
    try{
      if(path==='/')return send('text/html; charset=utf-8',html)
      if(path==='/preview.js')return send('text/javascript',js.contents)
      if(path==='/runtime.wasm'||/^\/actors\/[a-zA-Z0-9_-]+\.glb$/.test(path))
        return send(path.endsWith('wasm')?'application/wasm':'model/gltf-binary',await readFile(resolve(root,'public'+path)))
    }catch{}
    res.writeHead(404);res.end()
  })
  await new Promise((done,reject)=>server.once('error',reject).listen(49232,'127.0.0.1',done))
  return server
}
if(resolve(process.argv[1])===resolve(fileURLToPath(import.meta.url))){
  await serve()
  console.log('FxLab    '+url)
}
