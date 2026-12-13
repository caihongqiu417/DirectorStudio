import { build } from 'esbuild'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'
import { homedir } from 'node:os'

const mapRoot=fileURLToPath(new URL('../../../',import.meta.url))
const gateway='http://127.0.0.1:47960'
const mime={js:'text/javascript',css:'text/css',jpg:'image/jpeg',png:'image/png',webp:'image/webp',hdr:'application/octet-stream',glb:'model/gltf-binary'}
const timeout=()=>AbortSignal.timeout(3000)

export async function serve(){
  const bundle=await build({absWorkingDir:mapRoot,entryPoints:['tests/lookdev/local-light/demo.ts'],
    bundle:true,write:false,format:'esm',target:'es2022',outdir:'memory',define:{'process.env.NODE_ENV':'"production"'}})
  const files=new Map(bundle.outputFiles.map(f=>['/'+f.path.split(/[\\/]/).at(-1),f.contents]))
  const html='<!DOCTYPE html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>造境 · 局部布光</title><link rel="icon" href="data:,">'+
    (files.has('/demo.css')?'<link rel="stylesheet" href="/demo.css">':'')+'<body><main id="studio"></main><script type="module" src="/demo.js"></script></body></html>'
  const assetOnline=await fetch(gateway+'/data/skies/clear.hdr',{method:'HEAD',signal:timeout()}).then(r=>r.ok).catch(()=>false)
  const server=createServer(async(req,res)=>{
    const origin='http://127.0.0.1:'+server.address().port
    function json(status,value){res.writeHead(status,{'Content-Type':'application/json;charset=utf-8'}).end(JSON.stringify(value))}
    try{
      if(req.headers.host!=='127.0.0.1:'+server.address().port)return json(403,{error:'请从本机造境打开。'})
      const p=new URL(req.url,origin).pathname
      res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self' blob: data:; frame-ancestors 'none'")
      if(p==='/api/status'||p==='/api/chat'){
        if(p==='/api/chat'&&(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'))return json(403,{error:'需要同源请求。'})
        if(p==='/api/status'&&req.method!=='GET')return json(405,{error:'需要 GET。'})
        const status=await fetch(gateway+'/api/status',{signal:timeout(),redirect:'error'}).then(async r=>r.ok?await r.json():{})
        if(p==='/api/status')return json(200,status)
        if(status.local!==true)return json(503,{error:'本机模型未就绪。'})
        const input=[]
        let n=0
        for await(const chunk of req){n+=chunk.length;if(n>512*1024)return json(413,{error:'请求过大。'});input.push(chunk)}
        const controller=new AbortController()
        res.once('close',()=>{if(!res.writableEnded)controller.abort()})
        const result=await fetch(gateway+p,{method:'POST',redirect:'error',signal:controller.signal,headers:{Origin:gateway,'Content-Type':'application/json'},body:Buffer.concat(input)})
        return json(result.status,await result.json())
      }
      if(req.method!=='GET')return json(405,{error:'需要 GET。'})
      if(p==='/replay.zaojing'&&process.env.LOCAL_LIGHT_REPLAY){
        const dir=join(homedir(),'Documents','ZaojingReview','LocalLighting-20261212')
        const file=resolve(process.env.LOCAL_LIGHT_REPLAY),part=relative(dir,file)
        if(!part||part.startsWith('..')||isAbsolute(part)||extname(file)!=='.zaojing')return json(404,{error:'复播工程须来自本次交付目录。'})
        return res.writeHead(200,{'Content-Type':'application/octet-stream'}).end(await readFile(file))
      }
      if(p==='/')return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(html)
      const ext=p.split('.').at(-1)
      if(files.has(p))return res.writeHead(200,{'Content-Type':mime[ext]}).end(files.get(p))
      if(!/^\/data\/(textures|models|skies)\/[\w-]+\.(jpg|png|webp|glb|hdr)$/i.test(p))return json(404,{error:'没有此资源。'})
      let bytes
      if(assetOnline){
        const data=await fetch(gateway+p,{redirect:'error'})
        if(data.ok)bytes=Buffer.from(await data.arrayBuffer())
      }
      bytes??=await readFile(join(mapRoot,p.slice(1)))
      res.writeHead(200,{'Content-Type':mime[ext],'Cache-Control':'private,max-age=7200'}).end(bytes)
    }catch(error){if(!res.headersSent)json(503,{error:error.message});else res.end()}
  })
  await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok))
  const url='http://127.0.0.1:'+server.address().port
  console.log(url,assetOnline?'复用本机资源服务':'直接读取 MapStudio/data')
  return {server,url}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await serve()
