// The engine owns the native solve. Change a cloned presentation angle and
// optional pose keys. Never amend the input archive or a saved digest.
import {Euler,Quaternion,Vector3} from 'three'
const check=(ok,text)=>{if(!ok)throw new Error(text)}
const rad=Math.PI/180
const xyz=v=>[v?.x,v?.y,v?.z]
const vec=v=>{
  const values=xyz(v)
  check(values.every(Number.isFinite),'握面或转角缺少坐标')
  return new Vector3(...values)
}
const quat=v=>{
  const q=[...xyz(v),v?.w]
  check(q.every(Number.isFinite)&&Math.hypot(...q)>1e-8,'实测四元数无效')
  return new Quaternion(...q).normalize()
}
const fromEuler=v=>new Quaternion().setFromEuler(new Euler(...vec(v).multiplyScalar(rad).toArray(),'YXZ'))
function toEuler(q){
  const e=new Euler().setFromQuaternion(q,'YXZ')
  return Object.fromEntries(['x','y','z'].map(k=>[k,Math.fround(e[k]/rad)]))
}
function bind(doc,cueId){
  const cues=doc.handoffs?.filter(c=>c.id===cueId)
  check(cues?.length===1,'交接片段已经改变')
  const cue=cues[0]
  const calls=doc.handoffs.filter(c=>c.prop===cue.prop)
  const props=doc.props.filter(p=>p.id===cue.prop)
  const prop=props[0]
  check(calls.length===1&&props.length===1&&cue.missOnPurpose&&cue.followHolderRotation&&
    Number.isInteger(cue.carryEnd)&&cue.frame<cue.carryEnd-1&&cue.carryEnd<doc.duration,
    '仅适用一次明确落空、随手旋转并离手的道具')
  check(!prop.physics?.enabled&&!prop.bake?.poses?.length&&!prop.wear?.length&&
    prop.sockets?.some(s=>s.id===cue.giverPalmSocket),'此道具另有物理、穿戴控制或缺少握面')
  return {cue,prop}
}
export function previewAngle(doc,{cueId,propId,rotation,poses=[],receiver=[]}){
  const next=structuredClone(doc)
  const {cue,prop}=bind(next,cueId)
  check(prop.id===propId,'道具不匹配')
  check(vec(rotation).toArray().every(x=>Math.abs(x)<=360),'展示角应在一圈范围内')
  prop.rotation=Object.fromEntries(['x','y','z'].map(k=>[k,Math.fround(rotation[k])]))
  const used=new Set(next.actors.flatMap(a=>(a.poses??[]).map(k=>k.id)))
  for(const [role,keys] of [['giver',poses],['receiver',receiver]]){
    const arm=next.actors.find(a=>a.id===cue[role]),side=cue[role+'Hand']
    check(Array.isArray(keys)&&arm&&['Right','Left'].includes(side),'演员或肩部姿势无效')
    for(const key of keys){
      const {id,start,fadeIn,hold,fadeOut,joints,weight}=key
      const end=start+fadeIn+hold+fadeOut-1
      check(!used.has(id)&&/^[0-9a-f]{32}$/.test(id)&&[start,fadeIn,hold,fadeOut].every(Number.isSafeInteger)&&
        weight>0&&weight<=1&&Number.isFinite(weight)&&Math.min(fadeIn,hold,fadeOut)>0&&
        start>=cue.carryStart&&end<=cue.carryEnd-1&&(end<=cue.frame||start>=cue.frame),'肩肘姿势跨过交接或未归零')
      check(Array.isArray(joints)&&joints.length&&joints.every(j=>['Shoulder','UpperArm','Forearm','Hand'].includes(
        j.joint?.startsWith(side)?j.joint.slice(side.length):'')&&j.delayFrames===0&&
        Array.isArray(j.curve)&&!j.curve.length&&vec(j.degrees).length()<=45),'仅接收本次交接手臂的标准缓动')
      used.add(id)
      ;(arm.poses??=[]).push(structuredClone(key))
    }
  }
  return next
}

// sample(document, tick) returns the solved world {position,rotation} of
// the current prop. Reject a new solution if the release pose has changed.
export async function balanceAngle(doc,{cueId,axis,angle},sample){
  const {cue,prop}=bind(doc,cueId)
  const vecAxis=vec(axis)
  check(vecAxis.lengthSq()>1e-10&&Number.isFinite(angle)&&Math.abs(angle)<=90,'无效的局部旋转搜索')
  const tick=cue.carryEnd-1
  const ref=await sample(structuredClone(doc),tick)
  const base=quat(ref.rotation)
  let q=new Quaternion().setFromAxisAngle(vecAxis.normalize(),angle*rad).multiply(fromEuler(prop.rotation))
  for(let pass=0;pass<=5;pass++){
    const edit={cueId,propId:prop.id,rotation:toEuler(q)}
    const actual=await sample(previewAngle(doc,edit),tick)
    const driftMm=1000*vec(actual.position).distanceTo(vec(ref.position))
    const current=quat(actual.rotation)
    const driftDeg=current.angleTo(base)/rad
    if(driftMm<.001&&driftDeg<.001)return {edit,driftMm,driftDeg,passes:pass+1}
    q=fromEuler(edit.rotation).multiply(current.invert().multiply(base)).normalize()
  }
  throw new Error('末次持有姿态未收敛，请换方向或保留原样')
}

export async function angleCopy(original,{source,edit}){
  const {readPack,bytesOf,sha}=await import('../pack.mjs')
  const {zipSync}=await import('fflate')
  const input=await readPack(original)
  check(input.signature===source,'采样后工程已改变')
  const output=previewAngle(input.doc,edit)
  const files={...input.parts,'project.director':bytesOf(output)}
  delete files['package.sha256']
  const rows=[]
  for(const [name,bytes] of Object.entries(files))rows.push(await sha(bytes)+'  '+name+'\n')
  files['package.sha256']=new TextEncoder().encode(rows.join(''))
  const bytes=zipSync(files,{level:4,mtime:new Date(2000,0,1)})
  const opened=await readPack(bytes)
  for(const [name,sum] of input.hashes)if(name!=='project.director')
    check(opened.hashes.get(name)===sum,'出现非预期附件变更')
  return bytes
}
export {undoCopy as undoAngle} from '../early/candidate.mjs'

// Gate reviewed exports. The host must supply its trusted, immutable audit.
// Unreviewed trials are internal to the geometric search.
export async function reviewedAngleCopy(original,plan,audit){
  const {sha}=await import('../pack.mjs')
  check(audit?.clear===true&&audit.source===plan.source&&audit.copy===plan.copy&&
    audit.geometryAfterReleaseExact===true&&Array.isArray(audit.flags)&&!audit.flags.length,
    '缺少这份工程的完整蒙皮复核，或仍有相交')
  const bytes=await angleCopy(original,plan)
  check(await sha(bytes)===audit.copy,'复核后姿势或展示角发生变化')
  return bytes
}
