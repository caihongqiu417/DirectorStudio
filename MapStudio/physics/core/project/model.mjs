// A native clip is a read-only package plus a set of sampled performances.
// Only an explicit director edit can replace an interval with dynamics.
import {contactControl,place,contactPose} from './contact/model.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
export function choices(take){
  if(take.native.recorded)return []
  const {id,kind,samples,wear}=take.native
  if(kind==='contact')return [contactControl(take.native)]
  if(kind==='handoff')return samples.map((c,index)=>({id,action:'retake',index,
    label:(c.crossing?'帧间避让 · ':c.withdraw?'双手避让 · ':c.approach?'持物避让 · ':'接手落空 · ')+'退手 '+c.retreat+' 帧'+(c.pose?' · 缓出':''),note:c.crossing?
      '接收手在靠近和收回时分别让开。另存后可单独编辑这两段手腕姿势。请对照“双手避让”检查腕弯和松手。':c.withdraw?
      '交接前调握持，退手时接方手腕让开。另存后仍可编辑姿势键。请复核手腕转动和松开时机。':(c.approach?
      '交接前用实测手腕姿势减少道具穿插。另查手与手接触。':'')+'接收者移动 '+c.offset.map(n=>Math.round(n*100)).join(' / ')+
    ' 厘米（X / Y / Z）。第 '+c.start+' 帧起由重力接管。'+(c.pose?'给方手臂用 '+c.pose.fadeOut+
      ' 帧缓出，姿势键可另改。':'此版本仅采了双手和道具，松手时手腕可能跳动。')}))
  return [{id,action:'release',label:wear?'松开手中道具':'放开道具',
    value:take.native.active?.start??Math.min(wear?.end??take.frames.length-1,Math.max((wear?.start??0)+1,Math.ceil(take.fps*.6))),
    note:'输入第一帧自由运动的帧号。前一帧保留原位，脱手速度取自相邻的实测位置。'}]
}

export function choose(source,{action,id,index,value}){
  const take=structuredClone(source)
  const n=take.native
  check(n&&id===n.id&&choices(take).some(c=>c.action===action&&c.index===index),'该镜头没有这个试拍选项')
  if(n.kind==='contact')return place(take,value)
  const record=n.samples[index]
  const start=record?.start??value
  check(Number.isSafeInteger(start)&&start>(n.wear?.start??0)&&start<take.frames.length&&
    start<=(n.wear?.end??take.frames.length-1),'松手帧超出原持有区间')
  if(record)take.frames=record.frames
  if(n.heldActors)for(const [i,frame] of take.frames.entries()){
    frame.actors=(n.releaseSample?.start===start?n.releaseSample.actors:n.heldActors)[i]
  }
  const plan={signature:n.signature,id,kind:n.kind,link:n.link,start}
  if(record)plan.offset=record.offset
  if(record?.pose)plan.pose=record.pose
  if(record?.approach)plan.approach=record.approach
  if(record?.withdraw)plan.withdraw=record.withdraw
  if(record?.crossing)plan.crossing=record.crossing
  if(record?.sweep)n.review=record.sweep
  else delete n.review
  n.active=plan
  take.systems.rigid={releaseBody:id,firstFree:start,hz:240,bodies:structuredClone(n.colliders)}
  if(record){
    const cue=take.systems.scene.scene.interactions.find(c=>c.id===n.link)
    cue.end=start
    cue.missOnPurpose=true
    cue.release=record.retreat
    const receiver=take.systems.scene.scene.cast.find(a=>a.id===cue.receiver.actor)
    receiver.initial=record.origin.map((x,i)=>x+record.offset[i])
  }
  return take
}
export function track(take,cache){
  const {active,id}=take.native
  if(!active)return []
  check(cache.fps===take.fps&&cache.frames.length===take.frames.length,'请重新计算当前版本')
  return cache.frames.slice(active.start).map(f=>{
    if(active.kind==='contact')return contactPose(take,f)
    const pose=f.meshPoses?.find(p=>p.id===id)
    check(pose,'未找到道具姿态，请复查模型')
    return {tick:f.tick,id,position:pose.position,rotation:pose.rotation,scale:pose.scale}
  })
}
