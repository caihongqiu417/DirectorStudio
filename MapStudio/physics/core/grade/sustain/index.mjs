import {signature} from '../portguard/index.mjs'
import {solve} from '../recouple/index.mjs'
import {clock,grounded} from './phase.mjs'
import {followThrough} from './body.mjs'
export {clock,grounded,followThrough,signature}

// Seconds, and ratios of normal walking speed. A second pressing phase
// begins as the shoe takes over from the shin.
export const timing=Object.freeze({rate:.23,secondRate:.145,after:5/24,duration:21/24,
  ramp:2/24,crossfade:2/24,anticipate:-1/24,recover:7/24,extend:true})
export const pressTiming=Object.freeze({...timing,finishRate:.115,finishAfter:12/24,duration:25/24})
const check=(ok,msg)=>{if(!ok)throw Error(msg)}

export function schedule(source,measured,settings={}){
  const onset=measured.contacts.find(c=>c.part==='Shin'&&c.impulse>1e-6)
  if(!onset||!measured.contacts.some(c=>c.part==='Foot'&&c.side===onset.side&&c.tick>=onset.tick))return
  const options={...timing,...settings}
  for(const key of ['duration','after','anticipate','ramp','crossfade','recover'])options[key]*=source.fps
  if(options.finishAfter!==undefined)options.finishAfter*=source.fps
  return clock(source.frames.length,onset.tick,options)
}

export async function sustain(take,request,open,measure){
  const source=structuredClone(take)
  const {id,boxId,signature:expected}=request
  check(expected&&await signature(source)===expected,'原版摘要不符，请重新试算')
  check(!source.metadata?.sustain,'请从未经重定时的原动作开始')
  check(source.metadata?.grade?.id===id&&source.metadata?.grade?.supports?.length&&
    source.frames.every(f=>f.actors?.length===1&&f.actors[0].id===id&&!f.actors[0].hands&&!f.events?.length),
    '要求已贴坡的单人步行并且未绑定手部、额外事件')
  const run=measure??(p=>solve(p,{id,boxId},open))
  const original=await run(source,{id,boxId})
  const phase=request.controlPhase??schedule(source,original.measured,request.timing)
  if(!phase)return {original,note:'没有检测到可衔接的小腿及脚掌接触',previewOnly:true}
  const adjusted=grounded(source,id,phase)
  const driver=await run(adjusted.project,{id,boxId})
  const project=followThrough(adjusted.project,driver.raw,request.body)
  const result=await run(project,{id,boxId})
  check(await signature(project.systems)===await signature(source.systems),'物理配置与原作不同')
  check(expected===await signature(take),'原作已变化，预览作废')
  return {original,phase,driver,result,floor:adjusted.history,previewOnly:true}
}
