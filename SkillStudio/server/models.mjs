import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {readFile,access} from 'node:fs/promises'
import {dirname,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {createServer} from 'node:net'

async function freePort(){
  const socket=createServer()
  await new Promise((ok,fail)=>socket.once('error',fail).listen(0,'127.0.0.1',ok))
  const port=socket.address().port
  await new Promise(ok=>socket.close(ok))
  return port
}

export async function settings(root){
  if(process.env.SKILL_AI_URL) return {url:process.env.SKILL_AI_URL,model:process.env.SKILL_AI_MODEL||'default'}
  // 只复用本机已安装模型的文件位置。技能服务使用独立进程、端口和访问令牌。
  for(const path of [resolve(root,'.local/model.json')]){
    try{
      const config=JSON.parse(await readFile(path,'utf8'))
      if(!config.server||!config.weights||config.url)continue
      const unpack=c=>({server:resolve(dirname(dirname(path)),config.server),weights:resolve(dirname(dirname(path)),c.weights),
        ...(c.projector?{projector:resolve(dirname(dirname(path)),c.projector)}:{}),model:c.model})
      const c=unpack(config)
      await Promise.all([access(c.server),access(c.weights)])
      if(config.vision)c.vision=unpack(config.vision)
      return c
    }catch{}
  }
}
export class Models {
  constructor(config){this.config=config}
  queue=Promise.resolve()
  key=randomUUID()
  close(){clearTimeout(this.idle);this.proc?.kill();this.proc=undefined}
  async boot(c,signal){
    if(this.proc&&this.used===c)return this.url+'/v1/chat/completions'
    this.close()
    const port=await freePort()
    const url=this.url='http://127.0.0.1:'+port
    const args=['--model',c.weights,...(c.projector?['--mmproj',c.projector,'--image-min-tokens','256']:[]),
      '--alias',c.model,'--host','127.0.0.1','--port',String(port),'--api-key',this.key,'--no-webui','-c','8192','-np','1','-ngl','auto']
    const proc=spawn(c.server,args,{windowsHide:true,stdio:['ignore','ignore','pipe']})
    this.used=c; this.proc=proc
    let last=''
    proc.stderr.on('data',b=>last=(last+b).slice(-320))
    const ended=()=>{if(this.proc===proc)this.proc=undefined}
    proc.on('error',ended);proc.on('exit',ended)
    try{
      for(let i=0;i<250;i++){
        signal.throwIfAborted()
        if(this.proc!==proc){console.warn(last);throw Error('本机模型未能启动')}
        const ok=await fetch(url+'/health',{headers:{Authorization:'Bearer '+this.key},signal:AbortSignal.timeout(900)}).then(r=>r.ok,()=>false)
        if(ok)return url+'/v1/chat/completions'
        await delay(260)
      }
      throw Error('本机模型加载超时')
    }catch(e){this.close();throw e}
  }
  chat(params,vision,signal){
    const task=this.queue.then(async()=>{
      signal.throwIfAborted()
      clearTimeout(this.idle)
      const c=vision&&!this.config.url?this.config.vision:this.config
      if(!c)throw Error('没有可用的视觉模型')
      try{
        const url=c.url||await this.boot(c,signal)
        const key=c.url?process.env.SKILL_AI_KEY:this.key
        const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},
          body:JSON.stringify({model:c.model,messages:params.messages,temperature:.1,max_tokens:1200,
            response_format:{type:'json_schema',json_schema:{name:'skill',strict:true,schema:params.schema}}}),
          signal:AbortSignal.any([signal,AbortSignal.timeout(120000)])})
        if(!response.ok)throw Error('模型服务响应异常 '+response.status)
        const body=await response.json()
        return {raw:JSON.parse(body.choices[0].message.content).changes,model:c.model}
      } finally { this.idle=setTimeout(()=>this.close(),120000);this.idle.unref() }
    })
    this.queue=task.catch(()=>{})
    return task
  }
}
