import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {request as post} from 'node:http'
import {setTimeout as delay} from 'node:timers/promises'

// 本机同一端口轮换视觉和剧作模型。只结束自己启动的进程，等旧进程退完再加载新权重。
let active, timer, stopped=Promise.resolve(), queue=Promise.resolve()
const key = randomUUID()
export function shutdown(){
  clearTimeout(timer)
  if(active){
    const current=active
    active=undefined
    current.proc.kill()
    stopped=current.closed
  }
}
async function local(observe,signal){
  const path = new URL('../.local/model.json', import.meta.url)
  const settings = JSON.parse((await readFile(path,'utf8').catch(()=>{
    throw Error('未配置本地模型。请配置 .local/model.json 或打开已有作品。')
  })).replace(/^\uFEFF/,''))
  // 旧配置不含 writer，仍由同一台多模态服务处理两种请求。
  const config = !observe && settings.writer
    ? {...settings,projector:undefined,weights:undefined,model:undefined,...settings.writer} : settings
  if(!observe&&process.env.NPC_WRITER_DEVICE){
    config.device=process.env.NPC_WRITER_DEVICE
    config.gpuLayers=config.device==='none'?0:99
  }
  const signature=JSON.stringify(config)
  if(active?.signature===signature)return active.endpoint
  shutdown()
  await stopped
  signal?.throwIfAborted()
  const port = Number(config.port ?? 47973)
  const url = 'http://127.0.0.1:'+port
  if(!config.server||!config.weights||!config.model||!Number.isInteger(port)||port<=0||port>65535)
    throw Error('请检查模型的 server、weights、model 和 port 设置')
  const args=['-m',config.weights,...(config.projector?['--mmproj',config.projector]:[]),
    '--alias',config.model,'--host','127.0.0.1','--port',String(port),'--api-key',key,
    '-np','1','-ngl',String(config.gpuLayers??'auto'),'-c','8192','--no-webui',
    ...(config.threads?['--threads',String(config.threads)]:[]),
    ...(config.gpuLayers!==0&&config.device?['--device',config.device]:[]),
    ...(config.gpuLayers===0?['--device','none','--no-op-offload','--no-mmproj-offload']:[]),
    ...(config.reasoning===false?['--reasoning','off']:config.reasoning===true?
      ['--reasoning','on','--reasoning-format','deepseek','--reasoning-budget','1536']:[])]
  const proc=spawn(config.server,args,{windowsHide:true,stdio:['ignore','ignore','pipe']})
  const endpoint={url:url+'/v1',key,model:config.model,reasoning:config.reasoning,local:true}
  active={signature,endpoint,proc,closed:new Promise(resolve=>proc.once('close',resolve))}
  let failed=false, last=''
  proc.stderr.on('data',data=>{ last=(last+data).slice(-600) })
  proc.on('error',()=>{ failed=true })
  proc.on('exit',()=>{ failed=true; if(active?.proc===proc)active=undefined })
  try{
    for(let i=0;i<240&&!failed;i++){
      await delay(250,undefined,{signal})
      const ok=await fetch(url+'/v1/models',{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(800)})
        .then(async r=>r.ok&&(await r.json()).data?.some(m=>m.id===config.model)).catch(()=>false)
      if(ok && active?.proc===proc) return endpoint
    }
    console.error(last)
    throw Error('无法启动 '+config.model+'，请检查模型路径、内存和端口')
  }catch(error){
    if(active?.proc===proc)shutdown()
    throw error
  }
}

// CPU 忙时整段生成可能超过 fetch 的五分钟响应头限制。本机端口沿用宿主取消信号。
function localPost(url,{headers,signal,body}){
  return new Promise((resolve,reject)=>{
    const req=post(url,{method:'POST',headers,signal:signal??AbortSignal.timeout(900000)},res=>{
      if(res.statusCode===200)return resolve(new Response(res))
      res.resume()
      resolve({ok:false,status:res.statusCode})
    })
    req.on('error',reject)
    req.end(body)
  })
}
async function complete(endpoint,{messages,schema,signal,seed}){
  signal?.throwIfAborted()
  const tuning=endpoint.reasoning===false
    ? {temperature:0.7,top_p:0.8,top_k:20,min_p:0,chat_template_kwargs:{enable_thinking:false}}
    : endpoint.reasoning===true?{temperature:.62,top_p:.92,top_k:20,chat_template_kwargs:{enable_thinking:true}}:{temperature:0.65}
  const send=endpoint.local?localPost:fetch
  const r=await send(endpoint.url+'/chat/completions',{
    method:'POST',signal,redirect:'error',
    headers:{'Content-Type':'application/json',...(endpoint.key?{Authorization:'Bearer '+endpoint.key}:{})},
    body:JSON.stringify({model:endpoint.model,messages,...tuning,max_tokens:endpoint.reasoning===true?3200:schema.properties?.shot7||schema.properties?.facts?2000:1200,seed,
      response_format:{type:'json_schema',json_schema:{name:'npc_stage',strict:true,schema}}})
  })
  if(!r.ok) throw Error('模型请求失败 '+r.status+'，请检查上下文长度、视觉和 JSON Schema 支持')
  const data=await r.json()
  const json=data.choices?.[0]?.message?.content
  try {return {value:JSON.parse(json),model:endpoint.model}} catch {throw Error('模型未返回完整剧本，请缩短设定后重试')}
}

export async function generate(request){
  if(process.env.NPC_BASE_URL){
    return complete({url:process.env.NPC_BASE_URL.replace(/\/$/,''),key:process.env.NPC_KEY,model:process.env.NPC_MODEL},request)
  }
  // 即使直接并行调用 SDK，后一个请求也不能在前一份剧本生成途中切走模型。
  const task=queue.then(async()=>{
    clearTimeout(timer)
    try{
      request.signal?.throwIfAborted()
      const observe=request.messages.some(m=>Array.isArray(m.content)&&m.content.some(c=>c.type==='image_url'))
      return await complete(await local(observe,request.signal),request)
    }finally{
      if(active)timer=setTimeout(shutdown,180000).unref()
    }
  })
  queue=task.catch(()=>{})
  return task
}
