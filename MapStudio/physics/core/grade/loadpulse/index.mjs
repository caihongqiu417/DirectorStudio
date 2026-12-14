import {signature} from '../portguard/index.mjs'
import {pulse,articulate} from './curve.mjs'

export {signature}
const check=(v,m)=>{if(!v)throw Error(m)}

export async function loadpulse(source,solved,review,request){
  const {signature:expected,proof,summary,options}=structuredClone(request)
  const take=structuredClone(source),raw=structuredClone(solved),audit=structuredClone(review)
  check(expected&&expected===await signature(take)&&expected===raw.source&&proof===await signature(raw)&&
    summary===await signature(audit)&&expected===audit.source&&proof===audit.proof,'工程、表演或整面复核摘要不符')
  check(audit.quick===false&&audit.id===raw.id&&audit.boxId===raw.boxId&&
    audit.hz===take.systems.rigid.hz&&audit.fps===take.fps&&raw.fps===take.fps&&
    audit.sampled.samples===1+(raw.frames.length-1)*audit.hz/audit.fps&&raw.frames.length===take.frames.length,
    '受力轨或整面采样不完整')
  check((request.id===undefined||request.id===raw.id)&&(request.boxId===undefined||request.boxId===raw.boxId),
    '需要已复核的演员和箱体')
  check(!take.metadata.loadpulse&&take.metadata.grade?.id===raw.id&&take.frames.every(f=>
    f.actors?.length===1&&f.actors[0].id===raw.id&&!f.actors[0].hands&&!f.events?.length),
    '需要已有承重记录的单人步行，不能重复修改')
  const plan=pulse(take,raw,audit,options)
  if(!plan)return {previewOnly:true,note:'没有足够的单脚承重、同向受力与入箱证据，保留原轨'}
  const project=articulate(take,plan)
  project.metadata.loadpulse={source:expected,proof,summary,plan}
  check(await signature(source)===expected&&await signature(project.systems)===await signature(take.systems),
    '原件或物理配置发生变化')
  return {previewOnly:true,project}
}
