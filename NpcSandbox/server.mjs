import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {prepare,revise,extend,plan} from './sdk/index.mjs'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {synthesize} from './providers/voice.mjs'
import {generate,shutdown} from './providers/model.mjs'

const port=Number(process.env.NPC_PORT||47972)
const origin='http://127.0.0.1:'+port
const neural=existsSync(new URL('./.local/voice.json',import.meta.url))
const hasArenaSample=()=>['eclipse-ai.json','eclipse-ai.take.json'].every(name=>existsSync(new URL('./examples/'+name,import.meta.url)))
// An installed npm package can share dependencies with its host. Resolve only
// the two public asset roots, keeping the same URL allowlist for both layouts.
function assetUrl(file){
  if(file.startsWith('node_modules/three/'))
    return new URL('../'+file.slice('node_modules/three/'.length),import.meta.resolve('three'))
  if(file.startsWith('node_modules/mediabunny/dist/bundles/')){
    const bundled=new URL(file,import.meta.url)
    if(existsSync(bundled))return bundled
    return new URL('../../bundles/'+file.slice('node_modules/mediabunny/dist/bundles/'.length),import.meta.resolve('mediabunny'))
  }
  return new URL(file,import.meta.url)
}
const reels=process.env.NPC_REELS||(await readFile(new URL('./.local/reels.txt',import.meta.url),'utf8').catch(()=>'')).trim()
const routes=new Map([['/api/plan',plan],['/api/prepare',prepare],['/api/revise',revise],['/api/extend',extend]])
const types={js:'text/javascript',mjs:'text/javascript',html:'text/html',css:'text/css',glb:'model/gltf-binary',json:'application/json',jpg:'image/jpeg',png:'image/png'}
let busy=false
const server=createServer(async(req,res)=>{
  const end=(code,msg)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(msg))}
  try{
    if(req.headers.host!=='127.0.0.1:'+port||req.headers.origin&&req.headers.origin!==origin)
      return end(403,{error:'仅允许本机应用'})
    const path=req.url.split('?')[0]
    if(req.method==='POST'&&routes.has(path)){
      if(!req.headers['content-type']?.startsWith('application/json'))return end(415,{error:'需要 JSON'})
      if(busy)return end(409,{error:'上一段还在制作，请稍后再试'})
      const abort=new AbortController()
      res.on('close',()=>{if(!res.writableEnded)abort.abort()})
      const chunks=[]
      let n=0
      for await(const part of req){
        if((n+=part.length)>20*1024*1024)return end(413,{error:'输入超过 20 MB'})
        chunks.push(part)
      }
      const input=JSON.parse(Buffer.concat(chunks).toString())
      if(busy)return end(409,{error:'本机正在生成'})
      busy=true
      try{
        const fn=routes.get(path)
        const voice=input.take?.voice??input.voice??'system'
        const long=(input.take??input).cast?.length>2||(input.shotCount??6)>6
        const limit=voice==='qwen'?1800000:900000
        const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(long?limit*3:limit)])
        const speak=voice==='qwen'?async(lines,opts)=>{
          if(!neural)throw Error('已有配音可以播放。重配台词需配置 Qwen 配音，或选择系统声线重新生成整段。')
          // 视觉模型和配音模型分时使用显存，不影响其他工作台的服务。
          shutdown()
          return (await import('./providers/qwen-voice.mjs')).synthesize(lines,opts)
        }:synthesize
        const take=await fn(input,{generate,synthesize:speak,signal,workshop:true,scriptReview:input.scriptReview!==false})
        take.voice=voice
        end(200,take)
      }finally{busy=false}
      return
    }
    if(req.method!=='GET')return end(405,{error:'请求方法不支持'})
    if(path==='/api/status')return end(200,{busy,service:'npc-stage',remote:Boolean(process.env.NPC_BASE_URL),neural,eclipseAI:hasArenaSample()})
    if(/^\/review\/(dinner|friday|storm|afterbell|ferry|ferry-ai|eclipse|eclipse-ai)\.mp4$/.test(path)){
      const external=reels&&join(reels,path.slice(8))
      const movie=await readFile(external&&existsSync(external)?external:new URL('.'+path,import.meta.url))
      res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':movie.length,'Cache-Control':'no-cache'})
      return res.end(movie)
    }
    let file=path==='/'?'app/index.html':path.slice(1)
    const type=types[file.split('.').pop()]
    if(!/^(app|sdk|examples|node_modules\/mediabunny\/dist\/bundles|node_modules\/three\/(build|examples\/jsm))\/[A-Za-z0-9_./-]+$/.test(file)||
       file.includes('..')||!type)return end(404,{error:'文件不存在'})
    const data=await readFile(assetUrl(file))
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'})
    res.end(data)
  }catch(e){end(e.code==='ENOENT'?404:400,{error:e.message})}
})
function open(){
  if(process.argv.includes('--open')&&process.platform==='win32')spawn('explorer.exe',[origin],{windowsHide:true})
}
server.on('error',async e=>{
  if(e.code==='EADDRINUSE'&&await fetch(origin+'/api/status').then(r=>r.json()).then(j=>j.service==='npc-stage').catch(()=>false))open()
  else {console.error(e.message); process.exitCode=1}
})
server.listen(port,'127.0.0.1',()=>{ console.log('NPC 片场 '+origin);open() })
process.on('exit',shutdown)
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>process.exit())
