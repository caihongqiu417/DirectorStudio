import {signature} from '../portguard/index.mjs'
import {episodes,envelope,adjust} from './envelope.mjs'

export {signature}
const check=(v,m)=>{if(!v)throw Error(m)}

export async function legvolume(source,solved,review,rows,request){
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
  check(!take.metadata.legvolume&&take.metadata.grade?.id===raw.id&&take.frames.every(f=>
    f.actors?.length===1&&f.actors[0].id===raw.id&&!f.actors[0].hands&&!f.events?.length),
    '需要已有承重记录的单人步行，不能重复修改')
  const data=structuredClone(rows)
  check(await signature(data)===request.rows&&data.length===audit.sampled.samples&&
    data.every((r,i)=>Math.abs(r.timeFrame-i*take.fps/audit.hz)<1e-7)&&
    data.reduce((a,r)=>Math.min(a,r.gapMM),Infinity)===audit.sampled.closest.gapMM,'逐步整面记录不匹配')
  const plans=[]
  const {thresholdMM=14,stance,swing,transfer}=options??{}
  check(Number.isFinite(thresholdMM)&&thresholdMM>0,'需要正的入箱阈值')
  let project=take
  const events=episodes(take,raw,data,thresholdMM,!!transfer&&!stance)
  if(transfer&&stance)events.push(...episodes(take,raw,data,thresholdMM,true).filter(e=>e.transfer))
  for(const event of events){
    const settings=event.transfer?transfer:event.stance?stance:swing
    if(!settings)continue
    const plan=envelope(take,event,settings)
    if(!plan.vectors.length)continue
    for(const previous of plans){
      const shared=previous.vectors.some(v=>plan.vectors.some(w=>w.n===v.n))
      if(shared)check(previous.stance&&event.transfer&&previous.side!==event.side&&
        previous.event.time===event.time,'需要同一次承重内的左右腿接力')
    }
    project=adjust(project,plan)
    plans.push(plan)
  }
  if(!plans.length)return {previewOnly:true,note:'没有匹配的膝胫接触，保留原轨'}
  project.metadata.legvolume={source:expected,proof,summary,rows:request.rows,plans}
  check(await signature(source)===expected&&await signature(project.systems)===await signature(take.systems),
    '原件或物理配置发生变化')
  return {previewOnly:true,project}
}
