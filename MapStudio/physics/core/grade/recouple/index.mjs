import {signature} from '../portguard/index.mjs'
import {capture,compare} from '../push/metrics.mjs'
import {approach} from '../push/turn.mjs'
import {sampleRig} from '../feedback/chain/sample.mjs'
import {metrics} from '../feedback/chain/metrics.mjs'
import {onGrade} from './ground.mjs'
import {respond} from './react.mjs'
import {dist} from '../../../actors/math.mjs'

export {signature}
const check=(v,reason)=>{if(!v)throw Error(reason)}

// One physical solve per proposal. Capture only the necessary solved fields
// for the bone and contact audit, never substitute the prior box trajectory.
export async function solve(project,{id,boxId},open,progress=()=>{}){
  const source=await signature(project)
  const frames=[]
  const captureOpen=t=>{
    const tl=open(t)
    return {length:tl.length,dispose:()=>tl.dispose(),at(tick){
      const f=tl.at(tick)
      frames.push(structuredClone({tick,actors:f.actors,bodies:f.bodies.filter(b=>b.id===boxId),
        channels:{rigid:{proxies:f.channels.rigid.proxies,contacts:f.channels.rigid.contacts}}}))
      return f
    }}
  }
  const measured=capture(project,{id,boxId},captureOpen,progress)
  const read=()=>({length:frames.length,at:i=>frames[i],dispose(){}})
  const raw=await sampleRig(project,{id,boxId,signature:source},read)
  return {project,measured,raw}
}

export function propose(source,request,solved){
  const {id,boxId,axis}=request
  check(solved.raw.source===request.signature&&id===solved.raw.id&&boxId===solved.raw.boxId,'起始轨道不一致')
  const plan=approach(source,{id,axis},solved.measured)
  check(plan,'没有可定位的侧向小腿触箱动作')
  return plan
}

export function overview(base,version){
  const {raw,project,measured}=version
  const {peak,contact,impulse}=metrics(raw,raw,project)
  // Measure the new dynamic solution against itself for contact and floor.
  // Compare only actor joint geometry to the old take across separate solves.
  let changed=0,boneMM=0,shiftMM=0
  for(const [i,f] of raw.frames.entries()){
    const j=f.joints,b=base.raw.frames[i].joints
    const change=Math.max(...Object.keys(j).map(key=>1000*dist(j[key],b[key])))
    shiftMM=Math.max(shiftMM,change)
    changed+=+(change>1e-6)
    for(const side of ['Left','Right'])for(const [u,v] of [['Thigh','Shin'],['Shin','Foot'],['Foot','Toes']]){
      const a=side+u,c=side+v
      boneMM=Math.max(boneMM,1000*Math.abs(dist(j[a],j[c])-dist(b[a],b[c])))
    }
  }
  for(const k of ['bone','extraStep','jointShift','hip','addedLegArm','addedLegLeg'])delete peak[k]
  const change=compare(base.measured,measured)
  const {stats}=measured
  return {source:raw.source,changed,boneMM,shiftMM,contact,impulse,stats,change,peak}
}

export const defaults=Object.freeze({move:-105,stance:50,reach:125,turn:24,spread:12,lead:.08})
export async function recouple(source,request,open,progress=()=>{}){
  const t=structuredClone(source)
  check(request.signature&&request.signature===await signature(t),'镜头摘要已变化，请重新计算')
  const run=(project,label)=>solve(project,request,open,tick=>progress(label,tick))
  const original=await run(t,'original')
  const plan=propose(t,request,original)
  const options={...defaults,...request.options}
  const process=async(label,params,feedback=[])=>{
    const {take,passes}=onGrade(t,plan,params,feedback)
    check(await signature(take.systems)===await signature(t.systems),'求解配置发生变化')
    check(await signature(take.frames.map(f=>f.events))===await signature(t.frames.map(f=>f.events)),'手排事件发生变化')
    const solved=await run(take,label)
    return {...solved,passes}
  }
  const forward=await process('forward',options)
  const reverse=await process('reverse',{...options,move:-options.move})
  const outputs={original,forward,reverse}
  if(request.response){
    const radius=t.systems.rigid.proxies.find(p=>p.actor===plan.id&&p.joint===plan.side+'Shin')?.radius
    const correction=respond(forward.raw,plan,{...request.response,radius})
    const glide=request.response.glide??options.glide??0
    outputs.response=await process('response',{...options,glide},correction)
  }
  const report={previewOnly:true,plan,options,source:request.signature,results:{}}
  for(const [name,value] of Object.entries(outputs)){
    report.results[name]={...overview(original,value),floor:value.passes}
  }
  check(request.signature===await signature(source),'原作发生变化，预览作废')
  return {outputs,report}
}

// Cross-check the independent full mesh audit. Never turn an unverified
// preview into an approval. Compare each foot independently at physics Hz.
export async function inspect(version,audit,detail){
  const {raw,project}=version
  const {hz}=project.systems.rigid
  check(raw.source===await signature(project)&&audit.source===raw.source&&audit.proof===await signature(raw),
    '复核文件与动作、工程不一致')
  check(!audit.quick&&audit.id===raw.id&&audit.boxId===raw.boxId&&audit.hz===hz&&audit.fps===raw.fps&&
    audit.sampled.samples===1+(raw.frames.length-1)*hz/raw.fps,'需要同一工程的全部子步')
  const issues=[]
  if(!audit.impulses.proxySteps)issues.push('没有推箱冲量')
  if(audit.impulses.separatedSteps!==0)issues.push('受力子步两端同侧腿都已离箱')
  let direct=audit.impulses.directSeparatedSteps
  if(detail){
    check(detail.source===audit.source&&detail.proof===audit.proof&&detail.samples===audit.sampled.samples,
      '单部位复核与全身采样不一致')
    const entries=Object.values(detail.byJoint)
    if(entries.length)direct=entries.reduce((sum,entry)=>sum+entry.separated.reduce(
      (n,[a,b])=>n+1+Math.round((b-a)*hz/raw.fps),0),0)
  }
  if(direct===undefined)issues.push('缺少对应受力部位的独立复核')
  else if(direct!==0)issues.push('受力子步两端对应部位均离箱')
  if(Object.keys(audit.crossings).some(key=>key!=='LeftThigh-RightThigh'&&audit.crossings[key].length))
    issues.push('异侧大小腿或双鞋相交')
  if(audit.crossings['LeftThigh-RightThigh']?.length)issues.push('双大腿表面仍有交线')
  for(const side of ['Left','Right']){
    const foot=audit.soles[side]
    if(!(foot.minGap.mm>=0))issues.push(side+' 鞋底穿地')
    if(!(foot.maxSupportGap.mm<=1&&foot.maxDrift.mm<=1))issues.push(side+' 支撑间隙或滑动超出 1 毫米')
  }
  if(audit.sampled.inside)issues.push('排练表面仍穿入箱子')
  return {issues,directSeparatedSteps:direct,previewOnly:true}
}
