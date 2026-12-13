import type {MixEvent} from './events.js'
import {defaultMix,type MixSettings} from './settings.js'
export * from './events.js'
export * from './settings.js'
export {wav} from './wav.js'

export interface Stereo {left:Float32Array;right:Float32Array}
export interface Stems extends Stereo {music:Stereo;sfx:Stereo}

export interface MixOptions<E extends MixEvent=MixEvent> {
  duration:number
  sampleRate?:number
  events?:readonly E[]
  /** 每条音效 PCM 从该事件的局部 0 秒开始，数组顺序对应 events。 */
  sfx?:readonly (Float32Array|undefined)[]|((event:E,index:number)=>Float32Array|undefined)
  music?:Stereo
  mix?:Partial<MixSettings>
  /** seek 起点和读取长度，秒。duration 始终是整部作品时长。 */
  start?:number
  length?:number
}
const amp=(db:number)=>10**(db/20)
const trim=(db:number)=>{
  if(!Number.isFinite(db)||db< -96||db>24)throw RangeError('电平应在 -96 到 +24 dB 之间')
  return amp(db)
}
const sample=(s:number)=>{
  if(!Number.isFinite(s))throw RangeError('音源中有非有限采样')
  return s
}
const weight=(kind:string)=>kind==='contact'||kind==='shatter'?1:
  kind==='release'||kind==='shield'||kind==='dash'?.68:kind==='flight'?.15:.32

/** 分段峰值在每段首尾均生效。前看在原时间轴上完成，左右声道共享包络，不延后起音。 */
function smooth(peak:Float64Array,attack:number,release:number){
  for(let i=peak.length-2;i>=0;i--)peak[i]=Math.max(peak[i],peak[i+1]-1/attack)
  for(let i=1;i<peak.length;i++)peak[i]=Math.max(peak[i],peak[i-1]-1/release)
}
function envelope(peak:Float64Array,i:number,block:number){
  const k=Math.floor(i/block),u=i/block-k
  const a=Math.max(peak[k-1]??0,peak[k]),b=Math.max(peak[k],peak[k+1]??0)
  return a+(b-a)*u
}

export function mixTimeline<E extends MixEvent>(options:MixOptions<E>):Stereo{
  return render(options,false)
}

/** 两个分轨已经过同一主控包络，可直接相加还原混音。 */
export function mixStems<E extends MixEvent>(options:MixOptions<E>):Stems{
  return render(options,true) as Stems
}

const stereo=(n:number):Stereo=>({left:new Float32Array(n),right:new Float32Array(n)})
function render<E extends MixEvent>(options:MixOptions<E>,stems:boolean):Stereo|Stems{
  const {events=[],sampleRate:rate=48000,duration,music,sfx,start=0,length}=options
  const cfg={...defaultMix,...options.mix}
  if(!Number.isInteger(rate)||rate<8000||rate>192000)throw RangeError('采样率应为 8000 到 192000 Hz')
  const total=Math.round(duration*rate),offset=Math.round(start*rate)
  if(!Number.isSafeInteger(total)||duration<0||!Number.isFinite(start)||start<0||
    length!==undefined&&(!Number.isFinite(length)||length<0))throw RangeError('时间应为非负的有限秒数')
  const n=Math.max(0,Math.min(total-offset,length===undefined?total:Math.round(length*rate)))
  if(music&&music.left.length!==music.right.length)throw RangeError('伴奏左右声道应等长')
  if(!Number.isFinite(cfg.duckDb)||cfg.duckDb<0||cfg.duckDb>36)throw RangeError('让位量应在 0 到 36 dB 之间')
  const fade=Math.round((cfg.fadeMs??0)*rate/1000)
  if(!Number.isSafeInteger(fade)||fade<0)throw RangeError('淡化时长无效')
  const master=trim(cfg.masterDb),fx=trim(cfg.sfxDb),bed=trim(cfg.musicDb)
  const split=stems?{music:stereo(n),sfx:stereo(n)}:undefined
  const result={...stereo(n),...split}
  const {left,right}=result
  const mute=new Set(cfg.muted)
  if(!n||mute.has('master'))return result

  // 绝对毫秒网格，保留两级包络的有限前后文。裁剪处不会重置让位或限幅。
  const block=Math.round(rate/1000)
  const first=Math.max(0,Math.floor(offset/block)-300)*block
  const end=Math.min(total,(Math.ceil((offset+n)/block)+40)*block)
  const size=end-first
  const l=new Float64Array(size),r=new Float64Array(size)
  const duck=new Float64Array(Math.ceil(size/block)),limit=new Float64Array(duck.length)
  const voices=[]
  const triggers=cfg.duckKinds?.length?new Set(cfg.duckKinds):undefined
  const groups=new Map<string,number>()
  if(!mute.has('sfx')&&sfx&&cfg.solo!=='music')for(const [index,e] of events.entries()){
    if(mute.has(e.kind)||e.volume===0||cfg.solo&&cfg.solo!=='sfx'&&cfg.solo!==e.kind)continue
    if(!Number.isFinite(e.time)||e.time<0||!Number.isFinite(e.duration)||e.duration<0)
      throw RangeError('事件时间无效')
    const at=Math.round(e.time*rate)
    if(at>=end)continue
    const data=typeof sfx==='function'?sfx(e,index):sfx[index]
    if(!data?.length)continue
    const pan=e.pan??0,volume=e.volume??1
    if(!Number.isFinite(pan)||Math.abs(pan)>1||!Number.isFinite(volume)||volume<0||volume>1)
      throw RangeError('声像或事件音量无效')
    const key=at+'|'+e.kind
    groups.set(key,(groups.get(key)??0)+1)
    voices.push({e,at,data,key,pan,volume})
  }
  for(const {e,at,data,key,pan,volume} of voices){
    const count=groups.get(key)!
    const db=Object.hasOwn(cfg.gainsDb,e.kind)?cfg.gainsDb[e.kind]:0
    const gain=volume*fx*trim(db)/Math.pow(count,.75)
    const gl=Math.sqrt((1-pan)/2)*gain,gr=Math.sqrt((1+pan)/2)*gain
    const priority=triggers?(triggers.has(e.kind)?1:0):weight(e.kind),stop=Math.min(data.length,end-at)
    for(let j=Math.max(0,first-at);j<stop;j++){
      const i=at+j-first,v=sample(data[j])
      l[i]+=v*gl
      r[i]+=v*gr
      const k=Math.floor(i/block)
      duck[k]=Math.max(duck[k],priority*Math.min(1,Math.abs(v)*gain*7))
    }
  }
  const withMusic=music&&!mute.has('music')&&(!cfg.solo||cfg.solo==='music')
  const depth=cfg.ducking?1-amp(-cfg.duckDb):0
  if(withMusic&&depth)smooth(duck,20,200)
  for(let i=0;i<size;i++){
    const k=Math.floor(i/block)
    const j=i+first-offset
    if(split&&j>=0&&j<n){
      split.sfx.left[j]=l[i]
      split.sfx.right[j]=r[i]
    }
    if(withMusic&&i+first<music.left.length){
      const m=bed*(1-depth*envelope(duck,i,block))
      const ml=m*sample(music.left[i+first]),mr=m*sample(music.right[i+first])
      l[i]+=ml
      r[i]+=mr
      if(split&&j>=0&&j<n){
        split.music.left[j]=ml
        split.music.right[j]=mr
      }
    }
    const peak=master*Math.max(Math.abs(l[i]),Math.abs(r[i]))
    if(peak>.89)limit[k]=Math.max(limit[k],1-.89/peak)
  }
  smooth(limit,5,80)
  for(let i=0;i<n;i++){
    const j=offset+i-first
    const edge=fade?Math.min(1,(i+offset)/fade,(total-1-i-offset)/fade):1
    const gain=Math.min(master*(1-envelope(limit,j,block)),.89/Math.max(Math.abs(l[j]),Math.abs(r[j])))*edge
    left[i]=l[j]*gain
    right[i]=r[j]*gain
    if(split){
      split.sfx.left[i]*=gain
      split.sfx.right[i]*=gain
      split.music.left[i]*=gain
      split.music.right[i]*=gain
    }
  }
  return result
}
