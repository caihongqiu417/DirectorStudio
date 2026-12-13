import {spawn} from 'node:child_process'
import {statSync} from 'node:fs'
import {join,resolve} from 'node:path'

const maxBody=32*1024*1024,maxResponse=4*1024*1024
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,96}$/.test(value)&&
  !['constructor','prototype','__proto__'].includes(value)
const object=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).every(k=>keys.includes(k))
const error=(message,status=400)=>Object.assign(Error(message),{status})

function picture(url,pngOnly=false){
  if(typeof url!=='string'||url.length>maxBody)return false
  const match=/^data:image\/(png|jpeg|webp);base64,/.exec(url)
  if(!match||(pngOnly&&match[1]!=='png'))return false
  const bytes=url.slice(match[0].length)
  if(bytes.length>(pngOnly?512*1024:24*1024*1024)||bytes.length%4||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(bytes))return false
  // Check the container signature here. Decoding and dimensions belong to the
  // image reader in the CPU worker, which independently validates the request.
  const head=Buffer.from(bytes.slice(0,24),'base64')
  if(match[1]==='png')return head.subarray(0,8).toString('hex')==='89504e470d0a1a0a'
  if(match[1]==='jpeg')return head.subarray(0,3).toString('hex')==='ffd8ff'
  return head.toString('latin1',0,4)==='RIFF'&&head.toString('latin1',8,12)==='WEBP'
}

function encode(input){
  if(!object(input,['image','boxes','custom'])||!picture(input.image))
    throw error('请提供 PNG、JPEG 或 WebP 参考图。')
  const {boxes=[[0,0,999,999]],custom=[]}=input
  if(!Array.isArray(boxes)||!boxes.length||boxes.length>32||!boxes.every(b=>Array.isArray(b)&&b.length===4&&
    b.every(n=>Number.isInteger(n)&&n>=0&&n<=999)&&b[0]<b[2]&&b[1]<b[3]))
    throw error('检索框需按左、上、右、下填写 0 至 999 的整数，最多 32 个。')
  const ids=new Set()
  if(!Array.isArray(custom)||custom.length>16)throw error('自有素材最多 16 件。')
  for(const item of custom){
    if(!object(item,['id','files'])||!id(item.id)||ids.has(item.id)||!Array.isArray(item.files)||
      item.files.length!==4||!item.files.every(f=>picture(f,true)))
      throw error('每件自有素材需要独立编号和四张 PNG 视图。')
    ids.add(item.id)
  }
  const line=JSON.stringify(input)+'\n'
  if(Buffer.byteLength(line)>maxBody+1)throw error('参考资料总量超过 32 MB。')
  return {line,groups:boxes.length}
}

function result(data,groups){
  return object(data,['model','elapsedMs','matches'])&&typeof data.model==='string'&&data.model.length>0&&
    Number.isFinite(data.elapsedMs)&&data.elapsedMs>=0&&Array.isArray(data.matches)&&data.matches.length===groups&&
    data.matches.every(list=>Array.isArray(list)&&list.every(m=>object(m,['id','variant','score','sha256'])&&id(m.id)&&
      Number.isSafeInteger(m.variant)&&m.variant>=0&&m.variant<4096&&Number.isFinite(m.score)&&Math.abs(m.score)<=1&&
      typeof m.sha256==='string'&&/^[0-9a-f]{64}$/.test(m.sha256)))
}

function defaultHome(){
  return process.env.ZAOJING_SEARCH_HOME||
    (process.env.LOCALAPPDATA&&join(process.env.LOCALAPPDATA,'Zaojing','vision'))
}

/** Only the host chooses the executable, script and local index. Each child
 * has one outstanding line. A cancelled active job retires its pipe entirely. */
export class LocalSearch {
  constructor(root,home=defaultHome(),{start=spawn,timeoutMs=120000}={}){
    this.script=join(root,'tools','visual_index.py')
    this.home=home?resolve(home):null
    this.python=process.env.ZAOJING_SEARCH_PYTHON||'python'
    this.start=start
    this.timeoutMs=timeoutMs
    this.waiting=[]
  }
  get enabled(){
    try{
      return !!this.home&&['dinov2-small.onnx','catalog.npz'].every(name=>
        statSync(join(this.home,name),{throwIfNoEntry:false})?.isFile()===true)
    }catch{return false}
  }
  get full(){return this.waiting.length+(this.active?1:0)>=4}
  async search(input,signal){
    signal?.throwIfAborted()
    if(this.closed)throw error('本地检索已关闭。',503)
    if(!this.enabled)throw error('本机尚未配置图片检索。',503)
    if(this.full)throw error('正在检索的图片过多，请稍后再试。',429)
    const request=encode(input)
    return new Promise((resolve,reject)=>{
      const job={...request,resolve,reject,signal}
      job.abort=()=>this.cancel(job,signal.reason??error('已取消检索。'))
      signal?.addEventListener('abort',job.abort,{once:true})
      // Include time spent waiting in the deadline, including cold startup.
      job.timer=setTimeout(()=>this.cancel(job,error('本地图片检索超时。',504)),this.timeoutMs)
      this.waiting.push(job)
      this.pump()
    })
  }
  finish(job,failure,value){
    clearTimeout(job.timer)
    job.signal?.removeEventListener('abort',job.abort)
    if(failure!==null)job.reject(failure)
    else job.resolve(value)
  }
  cancel(job,reason){
    if(this.active===job)return this.retire(reason)
    const i=this.waiting.indexOf(job)
    if(i>=0){
      this.waiting.splice(i,1)
      this.finish(job,reason)
    }
  }
  pump(){
    if(this.closed||this.stopping||this.active||!this.waiting.length)return
    this.active=this.waiting.shift()
    try{
      if(!this.child)this.launch()
      const line=this.active.line
      this.active.line=null
      this.child.stdin.write(line)
    }catch{this.retire(error('无法启动本机图片检索，请检查 Python 和模型配置。',503))}
  }
  launch(){
    const env={...process.env}
    for(const key of Object.keys(env))if(key.toUpperCase()==='PYTHONPATH')delete env[key]
    const args=['-P','-u','-X','utf8',this.script,'--serve','--home',this.home]
    const child=this.child=this.start(this.python,args,{env,windowsHide:true,stdio:['pipe','pipe','pipe']})
    const fail=()=>{
      if(this.child===child)this.retire(error('本地图片检索意外停止，请检查 Python 和模型配置。',503))
    }
    child.on('error',fail)
    child.stdin.on('error',fail)
    child.stdout.on('error',fail)
    child.stderr.on('error',fail)
    child.stderr.resume()
    child.once('exit',fail)
    child.once('close',()=>{
      if(this.child===child)fail()
      if(this.stopping===child){this.stopping=null;this.pump()}
    })
    let pending=''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data',chunk=>{
      if(this.child!==child)return
      pending+=chunk
      const invalid=()=>this.retire(error('本机图片检索返回了无效数据。',502))
      if(!this.active||pending.length>maxResponse)return invalid()
      const end=pending.indexOf('\n')
      if(end<0)return
      if(end!==pending.length-1)return invalid()
      let data
      try{data=JSON.parse(pending)}catch{return invalid()}
      pending=''
      const job=this.active
      const reported=object(data,['error'])&&typeof data.error==='string'&&data.error
      if(!reported&&!result(data,job.groups))return invalid()
      this.active=null
      this.finish(job,reported?error(reported.slice(0,320)):null,data)
      this.pump()
    })
  }
  retire(reason){
    const child=this.child
    this.child=null
    if(this.active)this.finish(this.active,reason)
    this.active=null
    if(child){
      this.stopping=child
      child.kill('SIGKILL')
      // The close handler waits until stdio has drained before restarting.
    }else queueMicrotask(()=>this.pump())
  }
  close(){
    this.closed=true
    const reason=error('本地检索已关闭。',503)
    for(const job of this.waiting.splice(0))this.finish(job,reason)
    this.retire(reason)
  }
}
