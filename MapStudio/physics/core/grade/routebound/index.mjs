import {contactPlan,signature} from '../deflect/index.mjs'
import {walk} from '../deflect/walk.mjs'
import {stretchWalk} from './clock.mjs'
import {rehearsal} from './limbs.mjs'
import {brace} from './brace.mjs'

export {signature}
const check=(v,m)=>{if(!v)throw Error(m)}

// Map the new sampling instants to the original motion capture clock. The
// previous upper body animation is already part of the sampled pose.
function compose(times,mapping){
  if(!mapping)return times
  return times.map(t=>{
    const l=Math.floor(t),h=Math.ceil(t)
    return mapping[l]+(mapping[h]-mapping[l])*(t-l)
  })
}

export async function routebound(source,raw,options){
  const {id,boxId,signature:expected,proof,axis,shiftMM=0,clock={},mannequin,depthMM=0}=structuredClone(options)
  check(Number.isFinite(shiftMM)&&Math.abs(shiftMM)<=60,'横移上限为 60 毫米')
  const take=structuredClone(source),measured=structuredClone(raw)
  check(expected&&await signature(take)===expected&&measured.source===expected&&
    proof&&await signature(measured)===proof,'工程或原始受力摘要不符')
  check(take.metadata.grade?.id===id&&!take.metadata.routebound&&!take.metadata.deflect&&
    take.frames.every(f=>f.actors?.length===1&&f.actors[0].id===id&&!f.actors[0].hands&&!f.events?.length),
    '请提供未调位的单人贴坡步行，不能含手部交互或手排事件')
  const plan=contactPlan(take,measured,{id,boxId,axis})
  if(!plan)return {previewOnly:true,note:'没有实测腿脚推箱，保留原轨'}
  const shifted=shiftMM?walk(take,plan,{approach:shiftMM/1000}):take
  const adjusted=depthMM!==0?brace(shifted,plan,depthMM):shifted
  const {project,time,history}=stretchWalk(adjusted,measured,clock)
  project.metadata.sustain.phase=compose(time.phase,take.metadata.sustain?.phase)
  project.metadata.routebound={plan,source:expected,proof,shiftMM,clock,time,history}
  if(depthMM)project.metadata.routebound.depthMM=depthMM
  check(await signature(source)===expected&&await signature(project.systems)===await signature(take.systems),
    '原件或物理配置变化')
  if(mannequin){
    project.systems.rigid=rehearsal(project,id,mannequin)
    project.metadata.routebound.mannequin=mannequin
  }
  return {previewOnly:true,project}
}
