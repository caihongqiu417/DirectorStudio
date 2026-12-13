import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'

export async function serve(out,port=0){
  const root=fileURLToPath(new URL('../../',import.meta.url))
  const bundle=await build({entryPoints:[join(root,'tests/packs/start.ts')],bundle:true,
    format:'esm',target:'es2022',write:false})
  const manifest=JSON.parse(await readFile(join(out,'manifest.json'),'utf8'))
  const allowed=new Set(['manifest.json',...Object.keys(manifest.profiles).map(k=>k+'.json'),...manifest.items.map(i=>i.file)])
  const server=createServer(async(req,res)=>{
    try{
      const path=req.url.slice(1)
      let type='application/octet-stream',data
      if(!path){type='text/html; charset=utf-8';data=await readFile(join(root,'app/packs/index.html'))}
      else if(path==='start.js'){type='text/javascript';data=bundle.outputFiles[0].contents}
      else if(allowed.has(path)&&/^[a-z0-9-]+\.(json|glb)$/.test(path)){
        type=path.endsWith('.glb')?'model/gltf-binary':'application/json'
        data=await readFile(join(out,path))
      }else if(/^ground\/[a-z0-9]+\.jpg$/.test(path)){
        type='image/jpeg'
        data=await readFile(join(root,'data/textures',path.slice(7)))
      }else if(/^data\/models\/[a-zA-Z0-9_-]+\.glb$/.test(path)){
        type='model/gltf-binary'
        data=await readFile(join(root,path))
      }else throw Error()
      res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'}).end(data)
    }catch{res.writeHead(404).end()}
  })
  server.listen(port,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port
  return {server,url}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {url}=await serve(process.argv[2])
  console.log('造境 · 部件工坊',url)
}
