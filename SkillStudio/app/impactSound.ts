import type {Skill,Contact} from '../sdk/model.js'
import {designSfx,renderSfx,type SfxParams,type SfxRecipe} from '../contrib/soundfx/index.js'

export type StrikeStage='charge'|'release'|'contact'
export interface StrikeCue {kind:StrikeStage;time:number;duration:number;shot:number}

/** 只读取发力。幅度、范围和视觉开关不改变音高、触发时刻或命中判定。 */
export function soundWeight(s:Skill){
  const w=s.expression?.weight??1
  return Number.isFinite(w)?Math.max(.4,Math.min(1.8,w)):1
}
export function audibleContact(c:Contact){
  return c.target>0&&!c.immune&&!c.secondary
}
const heavy=(s:Skill)=>s.melee?.kind==='heavy'||s.melee?.kind==='empowered'
export const swing=(s:Skill)=>!!s.melee||s.pattern==='sweep'

/** 挥声从动作经过空气时开始。接触独立按运行时事件出声，挥空不补撞击。 */
export function strikeCue(s:Skill,kind:StrikeStage,time:number,shot=0):StrikeCue{
  const lead=swing(s)?Math.min(s.release,heavy(s)?.19:!s.melee||s.melee.kind==='sweep'?.16:.105):0
  if(kind==='release')return {kind,shot,time:time-lead,duration:lead?lead+.105:.45}
  return {kind,shot,time,duration:kind==='charge'?s.release:s.melee?.kind==='basic'?.42:.78}
}

/** 对齐两条音频通路，同一个小节用固定变体，时间选区仍按作品秒判定。 */
export function voiceKey(s:Skill,c:StrikeCue,recipe?:SfxRecipe){
  return [s.sound,s.melee?.kind,soundWeight(s),c.kind,c.shot%5,c.duration,
    recipe?.windows.some(w=>!w.relative)?c.time:''].join('|')
}

// 接触层的力度来自低频持续时间、重心下移和高频让位。各层不改变总线增益。
function hitBody(length:number,rate:number,weight:number,seed:number,p:SfxParams){
  const out=new Float32Array(length)
  if(p.gainDb<=-80)return out
  const level=10**(p.gainDb/20)*(.44+.86*p.strength)/Math.sqrt(1+.26*p.distanceM)
  const hz=(117-58*weight)*2**(p.pitch/48)
  const ring=.023+.023*weight
  const attack=Math.max(.00018,p.attackMs*.00026)
  const duration=Math.min(.29,length/rate)
  let phase=0,low=0,mid=0,state=seed
  const bassFilter=1-Math.exp(-2*Math.PI*460/rate)
  const highFilter=1-Math.exp(-2*Math.PI*(1750+p.brightness*3400)/rate)
  for(let i=0;i<duration*rate&&i<length;i++){
    const t=i/rate
    state=(Math.imul(state,1664525)+1013904223)>>>0
    const noise=state/2147483648-1
    mid+=highFilter*(noise-mid);low+=bassFilter*(mid-low)
    phase+=2*Math.PI*hz*(1+1.82*Math.exp(-t/.011))/rate
    const body=(.38+.09*weight)*Math.sin(phase)*Math.exp(-t/ring)
    const knock=(.29-.1*weight)*Math.sin(phase*2.23)*Math.exp(-t/.019)
    const edge=(mid-low)*(.91-.32*weight)*p.transient*Math.exp(-t/.009)
    const reflection=t<.029?0:.074*Math.sin(phase*1.43)*Math.exp(-(t-.029)/.036)*Math.min(1,(t-.029)/.002)
    const fade=Math.min(1,(i+1)/(attack*rate))*Math.max(0,Math.min(1,(duration-t)*90))
    out[i]=(body+knock+edge+reflection)*level*fade
  }
  return out
}

/** 局部单声道浮点 PCM。音量只在宿主混音一次，缓存可跨相同力度的招式复用。 */
export function strikePcm(s:Skill,c:StrikeCue,rate:number,recipe=designSfx(s.sound)){
  const w=(soundWeight(s)-.4)/1.4
  const weight=heavy(s)?.14+.86*w:w
  const seed=673+71*(c.shot%5)
  const params={...recipe,...recipe.events[c.kind]}
  const values={
    ...recipe.events[c.kind],
    tension:Math.min(1,params.tension*.45+weight*.64),
    pitch:Math.max(-24,Math.min(24,params.pitch+3-7*weight)),
  }
  // 挥过只保留气流和移动中的泛音。把原配方对出手的编辑带入同一个声源。
  const kind=c.kind==='release'&&swing(s)?'miss':c.kind
  const shaped:SfxRecipe={...recipe,events:{...recipe.events,[kind]:values},
    windows:recipe.windows.filter(w=>!w.kind||w.kind===c.kind).map(w=>({...w,kind}))}
  const data=renderSfx(shaped,{...c,kind,seed},rate)
  if(c.kind==='contact'){
    const body=hitBody(data.length,rate,weight,seed,params)
    for(const window of shaped.windows){
      const offset=window.relative?0:c.time
      const a=Math.round((window.start-offset)*rate),b=Math.round((window.end-offset)*rate)
      if(b<=0||a>=body.length||b<=a)continue
      const part=hitBody(body.length,rate,weight,seed,{...params,...window.patch})
      for(let i=Math.max(0,a);i<Math.min(body.length,b);i++){
        const x=Math.min(1,Math.min(i-a,b-i)/Math.min(.005*rate,(b-a)/3))
        body[i]+=(part[i]-body[i])*x*x*(3-2*x)
      }
    }
    for(let i=0;i<data.length;i++){
      const t=i/rate
      const tail=.42+.38*Math.min(1,t/.057)
      data[i]=.79*Math.tanh((body[i]+data[i]*tail)/.79)
    }
  }else{
    const gain=c.kind==='charge'?.78:swing(s)?1.28:.8
    for(let i=0;i<data.length;i++){
      const u=i/data.length
      const arc=c.kind==='charge'?.6+.65*u:u<.5?1:.4+1.2*(1-u)
      data[i]*=gain*arc
    }
  }
  return data
}
