import { once } from 'node:events'
import { createReadStream } from 'node:fs'
import { randomInt } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, extname, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root=fileURLToPath(new URL('../../',import.meta.url))
const html=`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>造境 · 拼造型</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/index.css"></head>
<body><div id="root"></div><script type="module" src="/index.js"></script></body></html>`
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.glb':'model/gltf-binary','.hdr':'application/octet-stream',
  '.jpg':'image/jpeg','.json':'application/json'}
const asset=/^\/data\/(?:models\/[\w-]+\.glb|textures\/[\w-]+\.jpg|skies\/[\w-]+\.hdr|credits\.json|packs\/textures\.json)$/

/** Build once in memory. Only the bundled UI and local catalogue are reachable. */
export async function serve(){
  const data=await realpath(resolve(root,'data'))
  const {outputFiles}=await build({absWorkingDir:root,entryPoints:['app/assembly/index.tsx'],
    bundle:true,format:'esm',target:'es2022',outdir:'.',write:false,
    define:{'process.env.NODE_ENV':'"production"'}})
  const files=new Map(outputFiles.map(f=>['/'+basename(f.path),f.contents]))
  files.set('/index.html',html)
  const server=createServer(async(req,res)=>{
    const fail=code=>{res.writeHead(code);res.end()}
    const host='127.0.0.1:'+req.socket.localPort
    if(req.headers.host!==host)return fail(403)
    if(req.method!=='GET'&&req.method!=='HEAD')return fail(405)
    try{
      const {pathname}=new URL(req.url,'http://'+host)
      const key=pathname==='/'?'/index.html':pathname
      const body=files.get(key)
      let file
      if(!body){
        if(!asset.test(key))return fail(404)
        file=await realpath(resolve(data,key.slice('/data/'.length)))
        if(!file.startsWith(data+sep)||extname(file)!==extname(key))return fail(404)
      }
      res.writeHead(200,{'Content-Type':mime[extname(key)],
        'Cache-Control':file?'private, max-age=3600':'no-store',
        'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':"default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; worker-src 'self' blob:; frame-ancestors 'none'"})
      if(req.method==='HEAD')return res.end()
      if(body)return res.end(body)
      await pipeline(createReadStream(file),res)
    }catch{
      if(!res.headersSent)fail(404)
      else res.destroy()
    }
  })
  // Some Windows dynamic ranges include ports blocked by Chrome (e.g. 10080).
  for(let attempt=0;attempt<32;attempt++){
    server.listen(randomInt(49152,65536),'127.0.0.1')
    try{await once(server,'listening');break}
    catch(e){if(attempt===31||!['EADDRINUSE','EACCES'].includes(e.code))throw e}
  }
  return {url:'http://127.0.0.1:'+server.address().port+'/',
    close:()=>new Promise(done=>{server.close(()=>done());server.closeAllConnections()})}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {url}=await serve()
  console.log(url)
}
