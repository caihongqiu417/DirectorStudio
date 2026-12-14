// A native clip is a read-only package plus a set of sampled performances.
// Only an explicit director edit can replace an interval with dynamics.
import {contactControl,place,contactPose} from './contact/model.mjs'
import {bindParts,clearParts} from './motionfit/system.mjs'
import {applicable,applyPerformance} from './performance/overlay.mjs'
import {option as angleOption,change as changeAngle,retreatOption,changeRetreat} from './angle/preview.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
export function choices(take){
  if(take.native.recorded)return []
  const {id,kind,samples,wear}=take.native
  if(kind==='contact'){
    const first=contactControl(take.native)
    if(!take.native.fitted)return [first]
    return [first,{...first,index:1,fitted:true,label:'按鞋服碰撞 · '+take.native.spec.name,
      note:'按实采鞋服表面点推动道具。碰物表示物理求解产生冲量，可能比画面接触稍早。演员动作保持原样。'}]
  }
  const active=take.native.active
  const performance=applicable(take.native)&&!active.performance?[
    active.retreat?{id,action:'performance',label:'保持退手，松手时缓缓放开手指',
      note:'左侧是已确认的退手。右侧只改递出者松手后的手指。确认后用另存联动作品保留松指。'}:
    active.angle?{id,action:'performance',label:'保持角度，松手时缓缓放开手指',
      note:'左侧保留刚确认的持物角度。右侧只改松手后的手指。确认后另存联动作品即可保留松指。'}:
    {id,action:'performance',label:'交接时稳住肘部，松手时放开手指',
      note:'左侧为已确认的落地版。右侧显示播放器实采的肘部和手指。确认后可另存联动作品或试拍记录。'}]:[]
  const landing=active&&!active.landing&&take.systems.rigid?.releaseBody===id&&
    take.systems.scene?.scene?.bodies?.some(b=>b.id===id&&b.geometry)?[
    {id,action:'landing',label:'松手后按外形落地',
      note:'沿用已经确认的松手时刻和走位，按模型凸包重算自由运动。请看首次受力和回弹。凹槽与杯内壁按实心处理。'}]:[]
  if(kind==='handoff')return [...samples.map((c,index)=>({id,action:'retake',index,
    label:(c.crossing?'帧间避让 · ':c.withdraw?'双手避让 · ':c.approach?'持物避让 · ':'接手落空 · ')+'退手 '+c.retreat+' 帧'+(c.pose?' · 缓出':''),note:c.crossing?
      '接收手在靠近和收回时分别让开。另存后可单独编辑这两段手腕姿势。请对照“双手避让”检查腕弯和松手。':c.withdraw?
      '交接前调握持，退手时接方手腕让开。另存后仍可编辑姿势键。请复核手腕转动和松开时机。':(c.approach?
      '交接前用实测手腕姿势减少道具穿插。另查手与手接触。':'')+'接收者移动 '+c.offset.map(n=>Math.round(n*100)).join(' / ')+
    ' 厘米（X / Y / Z）。第 '+c.start+' 帧起由重力接管。'+(c.pose?'给方手臂用 '+c.pose.fadeOut+
      ' 帧缓出，姿势键可另改。':'此版本仅采了双手和道具，松手时手腕可能跳动。')})),...landing,...performance,...angleOption(take.native),...retreatOption(take.native)]
  return [{id,action:'release',label:wear?'松开手中道具':'放开道具',
    value:take.native.active?.start??Math.min(wear?.end??take.frames.length-1,Math.max((wear?.start??0)+1,Math.ceil(take.fps*.6))),
    note:'输入第一帧自由运动的帧号。前一帧保留原位，脱手速度取自相邻的实测位置。'},...landing]
}

export function choose(source,{action,id,index,value}){
  const take=structuredClone(source)
  const n=take.native
  check(n&&id===n.id&&choices(take).some(c=>c.action===action&&c.index===index),'该镜头没有这个试拍选项')
  if(action==='performance')return applyPerformance(take)
  if(action==='angle')return changeAngle(take)
  if(action==='retreat')return changeRetreat(take)
  if(action==='landing'){
    check(take.systems.rigid.firstFree===n.active.start,'请先确认松手帧')
    const measured=n.review&&n.landingReviews?.find(r=>r.base===n.review.copy)
    n.active.landing='convex@1'
    take.systems.rigid.hz=480
    delete n.review
    if(measured)n.review=measured.sweep
    // The free motion is different. A cached hand/prop report for the old
    // trajectory cannot describe even a single later frame of this version.
    take.frames=structuredClone(take.frames)
    for(const f of take.frames.slice(n.active.start))if(f.channels)delete f.channels.surfaces
    return take
  }
  if(n.kind==='contact'){
    clearParts(take)
    place(take,value)
    if(index!==1)return take
    const {parts,hz,margin,outputId,source}=n.fitted
    check(outputId&&outputId!==n.id&&outputId!==n.floor.id&&source===n.signature,'对应的演员或作品已改变')
    n.active.outputId=outputId
    return bindParts(take,parts,{margin,hz})
  }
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
  check(active.landing===cache.landing?.mode,'落地预览与当前版本不符，请重新计算')
  if(active.landing)check(cache.landing.source===take.native.signature&&cache.landing.id===id&&
    cache.landing.start===active.start,'落地缓存的作品、道具或松手帧不符')
  check(cache.fps===take.fps&&cache.frames.length===take.frames.length,'请重新计算当前版本')
  return cache.frames.slice(active.start).map(f=>{
    if(active.kind==='contact')return contactPose(take,f)
    const pose=f.meshPoses?.find(p=>p.id===id)
    check(pose,'未找到道具姿态，请复查模型')
    return {tick:f.tick,id,position:pose.position,rotation:pose.rotation,scale:pose.scale}
  })
}
