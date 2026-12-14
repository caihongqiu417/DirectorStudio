import {sub,len,unit,mul,dot,flat,cross} from '../../../actors/math.mjs'
import {signature} from '../portguard/index.mjs'
import {advance} from './time.mjs'
import {walk} from './walk.mjs'
export {signature}
const check=(ok,msg)=>{if(!ok)throw Error(msg)}

export function contactPlan(source,raw,{id,boxId,axis}){
  check(raw.id===id&&raw.boxId===boxId&&raw.fps===source.fps&&raw.frames.length===source.frames.length,
    '受力轨道不属于这个演员、箱子或片段')
  const parts=source.systems.rigid.proxies.filter(p=>p.actor===id&&/^(Left|Right)(Shin|Foot)$/.test(p.joint))
  const match=c=>c.impulse>1e-6&&[c.a,c.b].includes(boxId)&&parts.find(p=>[c.a,c.b].includes(p.id))
  const first=raw.frames.find(f=>f.contacts.some(match))
  if(!first)return
  const side=match(first.contacts.find(match)).joint.replace(/Shin$|Foot$/,'')
  const forward=flat(sub(raw.frames.at(-1).joints.Pelvis,raw.frames[0].joints.Pelvis))
  const az=axis??cross([0,1,0],forward)
  check(az.length===3&&az.every(Number.isFinite)&&len(flat(az))>.001,'缺少横移方向')
  const normal=unit(flat(az))
  const lateral=dot(normal,sub(first.joints.Pelvis,first.box.position))
  return {id,boxId,side,tick:first.tick,axis:mul(normal,lateral>=0?1:-1)}
}

// Source and measured replay are held separately. No box state is copied to
// the new take. The consumer must solve and inspect its own collision result.
export async function deflect(source,raw,request){
  const {id,signature:expected,proof,approachMM=0,releaseMM=0,lead=0,delay=0,returnPart=0}=request
  const take=structuredClone(source),measured=structuredClone(raw)
  check(expected&&await signature(take)===expected&&measured.source===expected&&proof&&
    await signature(measured)===proof,'工程或原始受力摘要不符')
  check(take.metadata.grade?.id===id&&!take.metadata.deflect&&take.frames.every(f=>
    f.actors?.length===1&&f.actors[0].id===id&&!f.actors[0].hands&&!f.events?.length),
    '请提供原始单人贴坡步行，不含手部交互或手排事件')
  check([approachMM,releaseMM,lead,delay,returnPart].every(Number.isFinite)&&
    approachMM>=0&&releaseMM>=0&&approachMM+releaseMM<=400&&returnPart>=0&&returnPart<=1&&lead>=0,
    '横移、节奏或回位幅度无效')
  const plan=contactPlan(take,measured,request)
  if(!plan)return {previewOnly:true,note:'没有测到腿脚推箱，保留原轨'}
  const options={approach:approachMM/1000,release:releaseMM/1000,delay,returnPart}
  if(request.plantMM!==undefined){
    check(Number.isFinite(request.plantMM)&&request.plantMM>=.25&&request.plantMM<=1,'请检查承重间隙')
    options.plantMM=request.plantMM
  }
  if(request.openMM!==undefined){
    check(Number.isFinite(request.openMM)&&Math.abs(request.openMM)<=80,'请检查横向开步幅度')
    options.open=request.openMM/1000
  }
  const project=walk(advance(take,id,lead),plan,options)
  Object.assign(project.metadata.deflect,{source:expected,proof,lead})
  check(await signature(source)===expected&&await signature(project.systems)===await signature(take.systems),
    '原工程或物理参数变化')
  return {previewOnly:true,project}
}
