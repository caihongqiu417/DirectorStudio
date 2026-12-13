// Local rotations in a common bone basis, Hamilton product, scalar last.
// No player, file access, skeleton convention or prior playback state.
const requireValue=(test,reason)=>{if(!test)throw new Error(reason)}
function unit(v){
  const q=[v?.x,v?.y,v?.z,v?.w]
  const norm=Math.hypot(...q)
  requireValue(q.every(Number.isFinite)&&norm>1e-12&&Number.isFinite(norm),'指骨局部四元数无效')
  return q.map(k=>k/norm)
}
const object=([x,y,z,w])=>({x,y,z,w})
const multiply=([a,b,c,d],[x,y,z,w])=>[
  d*x+a*w+b*z-c*y,d*y-a*z+b*w+c*x,d*z+a*y-b*x+c*w,d*w-a*x-b*y-c*z]
function blend(q,weight){
  // Normalized shortest-path interpolation reproduces the measured finger
  // channels. This is not an assumption about another host's Slerp routine.
  const [x,y,z,w]=q[3]<0?q.map(n=>-n):q
  return unit({x:x*weight,y:y*weight,z:z*weight,w:1+(w-1)*weight})
}
function channels(joints){
  requireValue(Array.isArray(joints)&&joints.length>0,'缺少指骨通道')
  const ids=new Map()
  for(const joint of joints){
    requireValue(typeof joint?.id==='string'&&joint.id&&!ids.has(joint.id),'指骨标识缺失或重复')
    ids.set(joint.id,joint)
  }
  return ids
}
export function captureRelease({fps,lastHeld,joints,seconds=.25}){
  requireValue(Number.isFinite(fps)&&fps>0&&Number.isFinite(seconds)&&seconds>0&&
    Number.isSafeInteger(lastHeld)&&lastHeld>=0,'请提供最后持有帧、作品帧率和缓出秒数')
  const length=Math.max(2,Math.round(fps*seconds))
  requireValue(Number.isSafeInteger(lastHeld+length),'缓出时长过长')
  const offsets=[]
  for(const [id,{raw,rotation}] of channels(joints)){
    const [x,y,z,w]=unit(raw)
    offsets.push({id,delta:object(multiply([-x,-y,-z,w],unit(rotation)))})
  }
  return {schema:'cine/finger-release@1',fps,lastHeld,length,offsets}
}

export function sampleRelease(plan,tick,joints,{occupied=false}={}){
  requireValue(plan?.schema==='cine/finger-release@1'&&Number.isSafeInteger(plan.lastHeld)&&
    plan.lastHeld>=0&&Number.isSafeInteger(plan.length)&&plan.length>=2&&Number.isSafeInteger(tick)&&
    tick>=0&&Number.isFinite(plan.fps)&&plan.fps>0,'无效的指骨缓出轨道或作品帧')
  const age=tick-plan.lastHeld
  if(occupied||age<=0||age>=plan.length)return {tick,active:false,weight:0,joints:[]}
  const progress=age/plan.length
  const weight=1-progress*progress*(3-2*progress)
  const offsets=channels(plan.offsets),current=channels(joints)
  requireValue(offsets.size===current.size,'指骨数量发生变化，请重新采样')
  const output=[]
  for(const [id,{raw}] of current){
    requireValue(offsets.has(id),'指骨绑定变化，请重新采样')
    const delta=blend(unit(offsets.get(id).delta),weight)
    const rotation=object(multiply(unit(raw),delta))
    output.push({id,raw:{x:raw.x,y:raw.y,z:raw.z,w:raw.w},rotation})
  }
  return {tick,active:true,weight,joints:output}
}
