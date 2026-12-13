import {spawn} from 'node:child_process'
import {readFile,access} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'

/** Launch only a locally configured llama.cpp, never executables supplied
 * by a scene. External services must be selected explicitly by the host. */
export class Inference {
  constructor(root) {
    this.root=root
    this.config=this.settings()
    this.key=randomUUID()
    this.queue=Promise.resolve()
  }
  async settings(){
    const path=join(this.root,'.local','model.json')
    if(process.env.ZAOJING_CHAT_URL) return {url:process.env.ZAOJING_CHAT_URL,model:process.env.ZAOJING_MODEL||'default'}
    if(!await access(path).then(()=>true,()=>false))return null
    const c=JSON.parse(await readFile(path,'utf8'))
    if(c.url)return c
    for(const k of ['server','weights','projector'])if(c[k])c[k]=resolve(this.root,c[k])
    if(c.vision) c.vision={...c.vision,server:c.server,weights:resolve(this.root,c.vision.weights),projector:resolve(this.root,c.vision.projector)}
    return c
  }
  async status(){
    const c=await this.config
    return {model:c?.model,vision:c?.vision?.model,ready:!!c,local:!!c&&(!c.url||['127.0.0.1','localhost','[::1]'].includes(new URL(c.url).hostname)),
      provider:c?.url?new URL(c.url).host:'llama.cpp', generator:process.env.ZAOJING_ASSET_URL?new URL(process.env.ZAOJING_ASSET_URL).host:null}
  }
  async launch(config){
    const base='http://127.0.0.1:'+(config.port||47967)
    const args=['-m',config.weights,...(config.projector?['--mmproj',config.projector]:[]),'--host','127.0.0.1','--port',String(config.port||47967),
      '--alias',config.model,'-c',String(config.context??12288),'-np','1','-ngl','auto','--api-key',this.key,
      '--no-webui','--image-min-tokens','1024']
    const proc=spawn(config.server,args,{windowsHide:true,stdio:['ignore','ignore','pipe']})
    this.child=proc
    let message=''
    proc.stderr.on('data',bytes=>{message=(message+bytes).slice(-700)})
    proc.on('error',e=>{message=e.message;if(this.child===proc){this.child=null;this.start=null}})
    proc.on('exit',()=>{if(this.child===proc){this.child=null;this.start=null}})
    for(let i=0;i<240;i++){
      if(this.child!==proc)throw Error('本地模型启动失败 '+message.slice(-400))
      const ok=await fetch(base+'/health',{headers:{Authorization:'Bearer '+this.key},signal:AbortSignal.timeout(900)}).then(r=>r.ok,()=>false)
      if(ok)return base+'/v1/chat/completions'
      await delay(300)
    }
    proc.kill()
    throw Error('等待视觉模型加载超时。')
  }
  chat(input,signal){
    // A vision/text switch replaces a single local process. Do not let a
    // second tab terminate the model before the active reply has arrived.
    const work=this.queue.then(()=>this.complete(input,signal))
    this.queue=work.then(()=>{},()=>{})
    return work
  }
  async complete({messages,schema,limit=2200,vision=false,seed},signal){
    signal.throwIfAborted()
    if(this.closed)throw Error('模型服务已关闭。')
    const began=performance.now()
    const config=await this.config
    const c=vision&&config?.vision?config.vision:config
    if(this.child&&this.current!==c){
      const stopped=once(this.child,'exit',{signal:AbortSignal.timeout(10000)})
      this.child.kill()
      await stopped
    }
    signal.throwIfAborted()
    if(this.closed)throw Error('模型服务已关闭。')
    this.current=c
    if(!c)throw Error('未连接模型，请按接入说明配置本地模型或兼容服务。')
    const cold=!c.url&&!this.start
    if(cold)this.start=this.launch(c).catch(error=>{this.start=null;throw error})
    const url=c.url||await this.start
    const ready=performance.now()
    const key=c.url?process.env.ZAOJING_CHAT_KEY:this.key
    const request={model:c.model,messages,temperature:.12,max_tokens:Math.min(6144,limit),
      ...(!c.url&&Number.isSafeInteger(seed)?{seed}:{}),
      response_format:{type:'json_schema',json_schema:{name:'map_plan',strict:true,schema}}}
    const resp=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},
      body:JSON.stringify(request),signal:AbortSignal.any([signal,AbortSignal.timeout(200000)])})
    if(!resp.ok)throw Error('模型服务 '+resp.status+' '+(await resp.text()).slice(0,300))
    const {choices,usage}=await resp.json()
    if(process.env.ZAOJING_TRACE==='1')console.log(choices[0].message.content.slice(0,1200))
    if(choices[0].finish_reason==='length')throw Error('方案超过模型的输出长度，请按分区规划。')
    const timing={mode:c.url?'endpoint':cold?'cold':'warm',startupMs:ready-began,answerMs:performance.now()-ready}
    return {plan:JSON.parse(choices[0].message.content),model:c.model,usage,timing}
  }
  async asset(input,signal){
    const url=process.env.ZAOJING_ASSET_URL
    if(!url)throw Error('请先设置模型生成服务。')
    const key=process.env.ZAOJING_ASSET_KEY
    const response=await fetch(url,{method:'POST',signal,headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(input)})
    if(!response.ok)throw Error('资产生成遇到错误 '+response.status)
    return Buffer.from(await response.arrayBuffer())
  }
  close(){this.closed=true;this.child?.kill()}
}
