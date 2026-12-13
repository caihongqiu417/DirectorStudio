import {build} from 'esbuild'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {Readable} from 'node:stream'
import {pathToFileURL} from 'node:url'

export async function serve(entry='tests/lookdev/player.ts'){
  // Only an in-memory bundle, never change dist or the host's model service.
  const result=await build({entryPoints:[entry],bundle:true,write:false,format:'esm',
    outdir:'memory',target:'es2022',define:{'process.env.NODE_ENV':'"production"'}})
  const files=new Map(result.outputFiles.map(file=>['/'+file.path.split(/[\\/]/).pop(),file.contents]))
  const name=entry.split('/').at(-1).split('.')[0]
  const html='<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>造境 · 光色试片</title><link rel="icon" href="data:,">'+
    (files.has('/'+name+'.css')?'<link rel="stylesheet" href="/'+name+'.css">':'')+
    '<body><script type="module" src="/'+name+'.js"></script></body></html>'
  const host='127.0.0.1'
  const upstream='http://'+host+':'+Number(process.env.LOOK_DATA_PORT||47960)
  const online=await fetch(upstream+'/data/skies/clear.hdr',{method:'HEAD',signal:AbortSignal.timeout(2500)})
    .then(r=>r.ok).catch(()=>false)
  const server=createServer(async(req,res)=>{
    try{
      if(req.method!=='GET'||req.headers.host!==host+':'+server.address().port)throw Error()
      const p=new URL(req.url,'http://'+host).pathname
      res.setHeader('Cross-Origin-Resource-Policy','same-origin')
      res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; worker-src 'self' blob:; frame-ancestors 'none'")
      if(p==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html)}
      if(files.has(p)){res.setHeader('Content-Type',p.endsWith('.js')?'text/javascript':'text/css');return res.end(files.get(p))}
      if(!/^\/data\/(textures|models|skies)\/[a-z0-9_.-]+\.(glb|jpg|hdr|png|webp)$/i.test(p))throw Error()
      if(!online)return res.end(await readFile('.'+p))
      const data=await fetch(upstream+p,{redirect:'error'})
      if(!data.ok)throw Error()
      res.setHeader('Content-Type',data.headers.get('content-type')||'application/octet-stream')
      Readable.fromWeb(data.body).pipe(res)
    }catch{res.writeHead(404).end()}
  })
  await new Promise((resolve,reject)=>server.listen(0,host,resolve).once('error',reject))
  const url='http://'+host+':'+server.address().port+'/'
  console.log(url,online?'复用本地素材服务 '+upstream:'仅读取本机 data/')
  return {server,url}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await serve()
