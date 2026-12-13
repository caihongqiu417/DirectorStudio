import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {extname,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
import {Models,settings} from './models.mjs'
import {hostSessions} from './sessions.mjs'
import {skillSchema} from '../dist/server/document.js'
import {modelRequest,resolveProposal} from '../dist/server/author.js'
const root=fileURLToPath(new URL('..',import.meta.url))
const port=Number(process.env.SKILL_PORT||48937)
const local='http://127.0.0.1:'+port
const sessions=hostSessions(local)
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.wasm':'application/wasm','.glb':'model/gltf-binary','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2','.bin':'application/octet-stream','.ogg':'audio/ogg','.wav':'audio/wav'}
const c=await settings(root),models=new Models(c)
const server=createServer(async(req,res)=>{
  function reply(body,status=200){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body))}
  try{
    if(req.headers.host!=='127.0.0.1:'+port||(req.headers.origin&&req.headers.origin!==local))return reply({},403)
    const path=decodeURIComponent(new URL(req.url,local).pathname)
    if(path==='/api/sessions'||path.startsWith('/api/sessions/'))return await sessions(path,req,reply)
    if(path==='/api/status')return reply({app:'skillstudio',model:c?.model,vision:!!(c?.vision||c?.url),remote:!!c?.url})
    if(path==='/api/design'&&req.method==='POST'){
      if(!req.headers['content-type']?.startsWith('application/json'))return reply({},415)
      let size=0;const data=[]
      for await(const chunk of req){size+=chunk.length;if(size>7e6)return reply({error:'参考资料太大'},413);data.push(chunk)}
      const input=JSON.parse(Buffer.concat(data).toString('utf8'))
      const r={text:String(input.text||'').slice(0,1200),base:skillSchema.parse(input.base),creating:!!input.creating,only:input.only,images:input.images}
      if(r.images&&(!Array.isArray(r.images)||r.images.length>6||r.images.some(s=>typeof s!=='string'||!/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(s))))throw Error('不能读取参考帧')
      const ac=new AbortController()
      res.once('close',()=>ac.abort())
      if(c&&!input.offline){
        const result=await models.chat(modelRequest(r),!!r.images?.length,ac.signal)
        return reply(resolveProposal(r,result.raw,result.model))
      }
      if(r.images?.length)throw Error('请启用视觉模型再添加参考')
      return reply(resolveProposal(r,null,'本地参数识别'))
    }
    if(req.method!=='GET'&&req.method!=='HEAD')return reply({},405)
    const file=path==='/'?'index.html':path.slice(1)
    for(const dir of ['dist','public']){
      if(dir==='dist'&&!['index.html','main.js','main.css'].includes(file))continue
      const base=resolve(root,dir),full=resolve(base,file)
      if(!full.startsWith(base+sep)||!mime[extname(full)])continue
      const info=await stat(full).catch(()=>null)
      if(info?.isFile()){
        res.writeHead(200,{'Content-Type':mime[extname(full)],'Content-Length':info.size,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'})
        createReadStream(full).on('error',()=>res.destroy()).pipe(res);return
      }
    }
    reply({},404)
  }catch(e){if(!res.destroyed)reply({error:e.name==='ZodError'?'工程参数不合法':e.message},400)}
})
function show(){if(process.argv.includes('--open'))spawn('rundll32.exe',['url.dll,FileProtocolHandler',local],{windowsHide:true,stdio:'ignore'}).unref()}
server.on('error',async e=>{
  if(e.code==='EADDRINUSE'&&await fetch(local+'/api/status').then(r=>r.json()).then(x=>x.app==='skillstudio',()=>false)){show();return}
  console.error(e);process.exitCode=1
})
server.listen(port,'127.0.0.1',()=>{console.log('SkillStudio '+local);show()})
process.once('exit',()=>models.close())
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>process.exit(0))
