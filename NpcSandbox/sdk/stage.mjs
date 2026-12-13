// 播放端不依赖 Node、模型服务或特定渲染器，时间来自宿主音频时钟。
export function validate(take){
  const {version,fps,frames,cues,cast,skills=[]}=take
  if(version!==1||fps!==30||!Number.isInteger(frames)||frames<1||frames>7200||
    !Array.isArray(cast)||cast.length<2||cast.length>8||!Array.isArray(cues)||!cues.length||cues.length>40)
    throw Error('作品格式或帧率不受支持')
  const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_.-]{1,64}$/.test(id)
  const ids=new Set(cast.map(p=>p.id))
  if(ids.size!==cast.length||cast.some(p=>typeof p.name!=='string'||!p.name||!validId(p.id))) throw Error('演员表不合法')
  if(!Array.isArray(skills)||skills.length>32||new Set(skills).size!==skills.length||!skills.every(validId))throw Error('技能表不合法')
  let end=0
  for(const c of cues){
    if(!ids.has(c.actor)||!ids.has(c.target)||c.actor===c.target||!Number.isInteger(c.frame)||c.frame<end||
      !Number.isInteger(c.frames)||c.frames<1||c.frame+c.frames>frames||typeof c.text!=='string'||
      !['speak','listen','approach','retreat','guard','skill','react'].includes(c.action)||
      (c.action==='skill'?!skills.includes(c.skill):!!c.skill)||typeof c.pcm!=='string'||c.pcm.length>Math.ceil(c.frames*1600/3)*4||
      (c.camera!==undefined&&!['auto','wide','pair','close'].includes(c.camera)))
      throw Error('作品动作、语音或时间区间无效')
    const bytes=c.pcm.length/4*3-(c.pcm.endsWith('==')?2:c.pcm.endsWith('=')?1:0)
    if(c.leadFrames!==undefined&&(!Number.isInteger(c.leadFrames)||c.leadFrames<0||c.leadFrames>60||
      c.action!=='speak'||!c.text||c.leadFrames>=c.frames||c.leadFrames*1600>bytes||
      /[^A]/.test(c.pcm.slice(0,Math.floor(c.leadFrames*1600*4/3)))))throw Error('对白留白无效')
    if(c.pcm.length%4||bytes%2||bytes>c.frames*1600||!/^[a-zA-Z0-9+/]*={0,2}$/.test(c.pcm))throw Error('作品语音格式无效')
    end=c.frame+c.frames
  }
  return take
}

// 只把实际演过的内容交给下一轮。半句被打断的台词不能写成对方已知的信息。
export function historyAt(take,frame,events=[]){
  const lines=[take.history,take.intervention,...take.cues.filter(c=>c.frame<frame).map(c=>
    [c.actor,c.action,c.skill,c.target,c.frame+c.frames<=frame?c.text:'（中断）'].filter(Boolean).join(' ')),...events]
  return lines.filter(Boolean).join('\n').slice(-3000)
}

export class Stage {
  #epoch=0
  #pending
  constructor({start,stop,cue,finish}){
    this.host={start,stop,cue,finish}
    this.frame=0
  }
  interrupt(){
    this.#epoch++
    this.#pending?.abort()
    this.#pending=undefined
    const active=this.take
    this.take=null
    if(active) this.host.stop(active,this.frame)
  }
  async replace(load){
    this.interrupt()
    const epoch=this.#epoch
    this.#pending=new AbortController()
    try{
      const take=await load(this.#pending.signal)
      if(epoch!==this.#epoch) return false
      this.#pending=undefined
      this.take=validate(take)
      this.frame=this.index=0
      this.host.start(take)
      return epoch===this.#epoch
    }catch(err){
      if(epoch!==this.#epoch) return false
      this.interrupt()
      throw err
    }
  }
  tick(seconds){
    const take=this.take
    if(!take||!Number.isFinite(seconds))return
    this.frame=Math.max(this.frame,Math.min(take.frames,Math.floor(seconds*take.fps+1e-7)))
    while(this.index<take.cues.length && take.cues[this.index].frame<=this.frame){
      const c=take.cues[this.index++]
      // 不在卡顿恢复后补发已经过期的战斗动作。
      if(c.frame+c.frames>this.frame) this.host.cue?.(c,this.frame-c.frame)
      if(take!==this.take)return
    }
    if(this.frame===take.frames){
      this.take=null
      this.host.finish?.(take)
    }
  }
}
