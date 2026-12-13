import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { root, web, external } from './dist.mjs'
import { Inference } from './inference.mjs'
import { VideoWorker } from './video.mjs'
import { LocalSearch } from './search.mjs'

const data=resolve(root,'data')
const webRoot=external?await realpath(web):web
const model=new Inference(root)
// Keep the original GPU preview and the optional temporal worker exclusive.
// Most workstations start without either model or any Python dependency.
const weights=process.env.ZAOJING_STREAM_WEIGHTS
const video=weights?new (await import('../neural/stream/worker.mjs')).TemporalWorker(
  weights,process.env.ZAOJING_VIDEO_PYTHON):new VideoWorker(root)
if(weights&&!video.enabled)throw Error('找不到白模或材质试色权重，请检查 ZAOJING_STREAM_WEIGHTS。')
const search=new LocalSearch(root)
const shelf=process.env.ZAOJING_WORKS?await (await import('./works.mjs')).workShelf(process.env.ZAOJING_WORKS):undefined
const mime={'.js':'text/javascript','.html':'text/html; charset=utf-8','.css':'text/css','.json':'application/json',
  '.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.hdr':'application/octet-stream','.glb':'model/gltf-binary','.woff2':'font/woff2'}
const fail=(res,status,error)=>{
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({error}))
}
async function body(req){
  const parts=[]
  let size=0
  for await(const item of req){
    size+=item.byteLength
    if(size>32*1024*1024)throw Error('参考资料总量超过 32 MB。')
    parts.push(item)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}
const server=createServer(async (req,res)=>{
  try{
    const authority='127.0.0.1:'+server.address().port
    if(req.headers.host!==authority)return fail(res,403,'请从本机工作台访问。')
    const current='http://'+authority
    const url=new URL(req.url,current)
    const path=decodeURIComponent(url.pathname)
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    if(path.startsWith('/api/')){
      if(path==='/api/search'||path==='/api/status')res.setHeader('Cache-Control','no-store')
      if(path==='/api/status'&&req.method==='GET'){
        res.setHeader('Content-Type','application/json')
        const works=shelf?await shelf.list().catch(()=>null):undefined
        return res.end(JSON.stringify({...await model.status(),video:!!video.enabled,...(weights?{temporal:true}:{}),search:search.enabled,works}))
      }
      if(shelf&&path.startsWith('/api/works/')&&(req.method==='GET'||req.method==='HEAD')){
        const sent=await shelf.send(path.slice('/api/works/'.length),res,req.method==='HEAD').catch(()=>false)
        if(!sent&&!res.headersSent)fail(res,404,'找不到这份作品。')
        return
      }
      if(req.method!=='POST'||url.origin!==current||req.headers.origin!==current||req.headers['content-type']!=='application/json')
        return fail(res,403,'请求需要来自同一工作台。')
      const controller=new AbortController()
      res.on('close',()=>{if(!res.writableEnded)controller.abort()})
      const input=await body(req)
      if(path==='/api/search'){
        try{
          const output=await search.search(input,controller.signal)
          res.setHeader('Content-Type','application/json')
          return res.end(JSON.stringify(output))
        }catch(e){
          if(!res.destroyed)fail(res,e.status??400,e.message)
          return
        }
      }
      if(path==='/api/frame'){
        if(video.active)return fail(res,429,'等待上一帧完成。')
        const output=await video.frame(input,controller.signal)
        res.setHeader('Content-Type','application/json')
        res.setHeader('Cache-Control','no-store')
        return res.end(JSON.stringify(output))
      }
      if(path==='/api/chat'){
        const output=await model.chat(input,controller.signal)
        res.setHeader('Content-Type','application/json')
        return res.end(JSON.stringify(output))
      }
      if(path==='/api/asset'){
        const bytes=await model.asset(input,controller.signal)
        res.setHeader('Content-Type', 'model/gltf-binary')
        return res.end(bytes)
      }
      return fail(res,404,'未知服务。')
    }
    if(req.method!=='GET'&&req.method!=='HEAD')return fail(res,405,'Only static reads are allowed')
    const folder=path.startsWith('/data/')?data:webRoot
    const relative=path==='/'?'index.html':path.slice(folder===data?6:1)
    let file=resolve(folder,relative)
    if(!file.startsWith(folder+sep)||!Object.hasOwn(mime,extname(file)))return fail(res,404,'未找到资源')
    if(external&&folder===webRoot){
      file=await realpath(file).catch(()=>'')
      if(!file.startsWith(folder+sep)||!Object.hasOwn(mime,extname(file)))return fail(res,404,'未找到资源')
    }
    const info=await stat(file).catch(()=>null)
    if(!info?.isFile())return fail(res,404,'找不到 '+relative)
    res.writeHead(200,{'Cache-Control':folder===data?'private, max-age=7200':'no-cache',
      'Content-Type':mime[extname(file)],'Content-Length':info.size,
      'Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob:; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; worker-src 'self' blob:; frame-ancestors 'none'"})
    if(req.method==='HEAD')return res.end()
    createReadStream(file).pipe(res)
  }catch(e){
    if(!res.headersSent)fail(res,400,e.message)
    else res.end()
  }
})
server.listen(Number(process.env.ZAOJING_PORT??47960),'127.0.0.1',()=>{
  const url='http://127.0.0.1:'+server.address().port+'/'
  console.log('ZAOJING_READY '+url)
  process.send?.({url})
})
function stop(){search.close();video.close();model.close();server.close();server.closeAllConnections()}
process.on('disconnect',stop)
process.on('SIGINT',stop)
process.on('SIGTERM',stop)
process.on('exit',()=>{search.close();video.close();model.close()})
