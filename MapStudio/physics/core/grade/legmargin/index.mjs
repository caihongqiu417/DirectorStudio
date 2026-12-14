import {signature} from '../portguard/index.mjs'
import {balance} from '../legclear/balance.mjs'
import {unit,mul,len,sub,dot,flat} from '../../../actors/math.mjs'

export {signature}
const check=(v,m)=>{if(!v)throw Error(m)}

// Only a sustained, measured late collision during supported stance
// justifies a release. Never extend the shot or guess the next footfall.
export function release(take,raw,audit,{pullMM=32,exponent=1.35,hold=.2}={}){
  check([pullMM,exponent,hold].every(Number.isFinite)&&pullMM>0&&pullMM<=50&&
    exponent>=1&&exponent<=3&&hold>0,'回收距离或时长无效')
  const end=raw.frames.length-1
  const supports=take.metadata.grade.supports.filter(w=>w.end===end)
  if(supports.length!==1)return
  const [w]=supports
  const side=w.side,joint=side+'Thigh'
  const parts=take.systems.rigid.proxies.filter(p=>p.actor===raw.id&&p.joint===joint)
  if(parts.length!==1)return
  const failed=new Set(audit.perBone[joint].frames)
  const loaded=i=>raw.frames[i].contacts.some(c=>c.impulse>1.e-6&&
    [c.a,c.b].includes(parts[0].id)&&[c.a,c.b].includes(raw.boxId))
  let start=end
  while(start>=w.start&&failed.has(start)&&loaded(start))start--
  if(end-start<Math.ceil(hold*take.fps)||start<0)return
  const back=flat(sub(raw.frames[0].joints.Pelvis,raw.frames[end].joints.Pelvis))
  if(len(back)<.01)return
  const axis=unit(back)
  const facing=i=>unit(flat(sub(raw.frames[i].joints[side+'Shin'],raw.frames[i].box.position)))
  if(Math.min(dot(axis,facing(start+1)),dot(axis,facing(end)))<.25)return
  const shifts=raw.frames.map((_,i)=>i<=start?{}:{
    [side]:mul(axis,pullMM*.001*Math.pow((i-start)/(end-start),exponent))
  })
  return {side,start:start+1,end,shifts,axis,pullMM,exponent,hold}
}

export async function legmargin(source,solved,review,request){
  const {signature:expected,proof,summary,options}=structuredClone(request)
  const take=structuredClone(source),raw=structuredClone(solved),audit=structuredClone(review)
  check(expected&&expected===await signature(take)&&expected===raw.source&&proof===await signature(raw)&&
    summary===await signature(audit)&&expected===audit.source&&proof===audit.proof,'工程、表演或整面复核摘要不符')
  check(audit.quick===false&&audit.id===raw.id&&audit.boxId===raw.boxId&&
    audit.hz===take.systems.rigid.hz&&audit.fps===take.fps&&raw.fps===take.fps&&
    audit.sampled.samples===1+(raw.frames.length-1)*audit.hz/audit.fps&&raw.frames.length===take.frames.length,
    '受力轨或整面采样不完整')
  check(!take.metadata.legmargin&&take.metadata.grade?.id===raw.id&&take.frames.every(f=>
    f.actors?.length===1&&f.actors[0].id===raw.id&&!f.actors[0].hands&&!f.events?.length),
    '需要已有承重记录的单人步行，不能重复修改')
  const plan=release(take,raw,audit,options)
  if(!plan)return {previewOnly:true,note:'收势时没有连续承重、受力和入箱，保留原轨'}
  const project=balance(take,raw.id,plan.shifts)
  project.metadata.legmargin={source:expected,proof,summary,plan}
  check(await signature(source)===expected&&await signature(project.systems)===await signature(take.systems),
    '原件或物理配置发生变化')
  return {previewOnly:true,project}
}
