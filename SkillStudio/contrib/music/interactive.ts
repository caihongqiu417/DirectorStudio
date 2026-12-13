import {mixStems,mixTimeline,type MixEvent,type Stems} from '../mixlab/index.js'
import {designSfx,kinds,renderSfx,type SfxKind,type SfxRecipe} from '../soundfx/index.js'
import {renderMusic} from './render.js'
import {parts,type MusicEvent,type MusicRecipe,type Part,type Stereo} from './types.js'

export interface AuditionOptions {
  mode:'full'|'bgm'|'fx'|'dry'
  part?:Part
  fxKind?:string
  musicDb?:number
  sfxDb?:number
}
type Controls=Omit<AuditionOptions,'mode'>

// 在左侧聚气并出手，经过中间，命中在右侧停住，落空继续向右。
// 真实宿主传入的 pan 和 volume 优先，声像和事件时间不回写乐谱。
const pan:Partial<Record<SfxKind,number>>={charge:-.29,release:-.22,flight:.04,contact:.28,miss:.62}
const palette:SfxRecipe={...designSfx(''),events:{
  charge:{material:'wind',pitch:-2,tension:.72,air:.58,strength:.73,attackMs:22,space:.33},
  release:{material:'pulse',pitch:3,strength:.76,transient:.78,tailMs:240,space:.15},
  flight:{material:'water',pitch:4,air:.67,strength:.69,brightness:.67,tailMs:310,space:.25},
  contact:{material:'glass',pitch:-3,strength:.87,transient:.86,resonance:.78,tailMs:660,space:.4,gainDb:-3},
  miss:{material:'wind',pitch:2,strength:.69,air:.84,transient:.17,tailMs:360,space:.17}
}}
const aliases=new Map<string,SfxKind>([
  ['windup','charge'],['gather','charge'],['launch','release'],['cast','release'],
  ['impact','contact'],['hit','contact'],['whiff','miss'],['projectile','flight']
])
function kindOf(value:string){
  const k=value.toLowerCase()
  return kinds.find(x=>x===k)??aliases.get(k)
}

function cast(kind:'contact'|'miss',start:number,seed:number,charge:number,travel:number,scale=1):MusicEvent[]{
  if(kind!=='contact'&&kind!=='miss'||!Number.isFinite(start)||start<0||!Number.isSafeInteger(seed))
    throw RangeError('请提供命中或落空、非负的蓄力时刻和整数种子')
  const stamp=(t:number)=>Math.round(t*1e9)/1e9
  const event=(k:string,at:number,length:number,offset:number)=>({
    kind:k,time:at===0?start:stamp(start+at*scale),duration:stamp(length*scale),seed:(seed+offset)>>>0
  })
  return [
    event('charge',0,charge,0),
    event('release',charge,Math.min(.44,travel),1),
    event('flight',charge+.04,travel-.04,2),
    event(kind,charge+travel,kind==='contact'?.96:.55,3)
  ]
}

/** 从指定时刻加入一次试听动作。传入的 time 对应蓄势起点，完整命中需预留 2.32 秒。 */
export function triggerCues(kind:'contact'|'miss',time:number,seed:number):MusicEvent[]{
  return cast(kind,time,seed,.82,.54)
}

/** 试听时间表。两种结果只换结算事件，起势、飞行和种子相同。实际演出直接使用宿主的事件表。 */
export function cuesFor(outcome:'contact'|'miss',duration:number):MusicEvent[]{
  if(!Number.isFinite(duration)||duration<0)throw RangeError('试听时长必须为非负秒数')
  if(!duration)return []
  const first=Math.min(1,duration/3.6)
  const events=cast(outcome,first,2711,.82,.54,first)
  if(duration>=9)events.push(...cast(outcome,Math.max(4.4,duration*.36),3529,.57,.43))
  if(duration>=16)events.push(...cast(outcome,Math.min(duration-5,duration*.69),9323,1.16,.75))
  return events
}

function prepare(r:MusicRecipe,events:readonly MusicEvent[],duration:number,rate:number,opts:Controls){
  const {part,fxKind,musicDb=-3,sfxDb=0}=opts
  if(part&&!parts.includes(part))throw RangeError('未知音乐声部')
  const score=part?structuredClone(r):r
  if(part)for(const key of parts)if(key!==part)score.layers[key].gain=0
  const focus=fxKind?kindOf(fxKind):undefined
  if(fxKind&&!focus)throw RangeError('未知音效声部')
  const cues:MixEvent[]=[]
  for(const e of events as readonly MixEvent[]){
    const kind=kindOf(e.kind)
    // 音效库对未知 kind 默认使用出手音。这里跳过宿主的非声音标记，防止凭空多响一次。
    if(kind)cues.push({...e,kind,pan:e.pan??pan[kind]??0})
  }
  const music=renderMusic(score,cues,duration,rate)
  return {duration,sampleRate:rate,music,events:cues,
    sfx:(e:MixEvent)=>!focus||focus===e.kind?renderSfx(palette,e,rate):undefined,
    // 配乐本身已随出手和接触收音。另给音效实际峰值少量空间，保留循环接缝。
    mix:{musicDb,sfxDb,duckDb:2.5,ducking:true,fadeMs:0}}
}

/** 同一次混音取得整轨及两个总线声部。独听不做峰值归一，保留整轨的电平与时间。 */
export function auditionStems(r:MusicRecipe,events:readonly MusicEvent[],duration:number,rate:number,opts:Controls={}):Stems{
  return mixStems(prepare(r,events,duration,rate,opts))
}

export function auditionMix(r:MusicRecipe,events:readonly MusicEvent[],duration:number,rate:number,opts:AuditionOptions):Stereo{
  const input=prepare(r,opts.mode==='dry'?[]:events,duration,rate,opts)
  switch(opts.mode){
    case 'full':case 'dry':return mixTimeline(input)
    case 'bgm':return mixStems(input).music
    case 'fx':return mixStems(input).sfx
    default:throw RangeError('未知试听模式')
  }
}
