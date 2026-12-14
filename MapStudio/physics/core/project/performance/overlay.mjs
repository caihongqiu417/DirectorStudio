// Keep SDK-only tracks separate from the native project. Only a measured
// version of the exact exported performance can offer this preview.
import {sha,bytesOf} from '../pack.mjs'
const check=(ok,why)=>{if(!ok)throw Error(why)}
const digits=['Thumb','Index','Middle','Ring','Little']

// Each layer is calibrated to exactly one exported package. A changed grip
// must never inherit the old arm track, even on the same timeline.
export const selectedLayer=n=>n?.active?.retreat?n.retreatEase:n?.active?.angle?n.ease:n?.combined
export function applicable(n){
  const layer=selectedLayer(n)
  const grip=n?.active?.retreat?n.retreat:n?.angle
  return n?.active?.landing==='convex@1'&&layer?.clip?.copy&&layer.clip.copy===n.review?.copy&&
    (!n.active.angle||layer.clip.copy===grip?.copy&&layer.clip.exchange===grip.exchange&&
      layer.clip.frames.every(f=>f.armActive===false&&(!f.fingers.active||f.tick>=n.active.start))&&
      layer.rows.every(r=>r.tick>=n.active.start&&layer.clip.frames[r.tick]?.fingers.active))&&
    layer.clip.cueId===n.active.link&&layer.clip.lastHeld===n.active.start-1
}
export function applyPerformance(take){
  const {native:n}=take
  check(applicable(n)&&!n.active.performance,'请先确认对应的外形落地版本')
  const {clip,rows,track,sweep}=selectedLayer(n)
  check(clip.fps===take.fps&&clip.duration===take.frames.length&&clip.frames.length===clip.duration&&
    ['Left','Right'].includes(clip.side)&&sweep.copy===clip.copy,'手臂轨道与作品不匹配')
  const side=clip.side
  const copy=structuredClone(take.frames)
  for(const entry of rows){
    const {tick,elbow,wrist,palm,rotation,points}=entry
    const actor=copy[tick]?.actors?.find(a=>a.id===clip.actor)
    const hand=actor?.hands?.[side.toLowerCase()]
    check(hand&&actor.joints?.[side+'Forearm']&&points.length===15&&
      Math.hypot(...wrist.map((v,k)=>v-hand.wrist[k]))<.00001,'手腕位置或关节已改变，请重采')
    actor.joints[side+'Forearm']=elbow
    actor.joints[side+'Hand']=wrist
    Object.assign(hand,{wrist,palm,rotation})
    for(const [k,name] of digits.entries()){
      const chain=points.slice(k*3,k*3+3)
      hand.fingers[name.toLowerCase()]=chain
      for(const [j,p] of chain.entries())actor.joints[side+name+(j+1)]=p
    }
  }
  take.frames=copy
  n.active.performance=track
  n.review=sweep
  return take
}

export async function verifiedTrack(take,signature){
  const n=take.native
  const layer=selectedLayer(n)
  check(applicable(n)&&n.active.performance&&layer.track===n.active.performance&&
    signature===layer.clip.copy,'这条手臂轨道属于另一版作品')
  const {clip,rows,sweep,track,evidence}=layer
  const bytes=bytesOf(clip)
  check(clip.schema==='cine/arm-track@1'&&await sha(bytes)===track&&
    await sha(bytesOf([rows,sweep]))===evidence&&JSON.stringify(n.review)===JSON.stringify(sweep),
    '手臂轨道或实采记录已改变')
  verifyPoseRows(take.frames,clip,rows)
  return bytes
}

function verifyPoseRows(frames,clip,rows){
  for(const r of rows){
    const actor=frames[r.tick]?.actors?.find(a=>a.id===clip.actor)
    const hand=actor?.hands?.[clip.side.toLowerCase()]
    const pts=digits.flatMap(d=>hand?.fingers?.[d.toLowerCase()]??[])
    const joints=digits.flatMap(d=>[1,2,3].map(i=>actor?.joints?.[clip.side+d+i]))
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
    check(hand&&same(pts,r.points)&&same(joints,r.points)&&same(hand.wrist,r.wrist)&&same(hand.palm,r.palm)&&
      same(hand.rotation,r.rotation)&&same(actor.joints[clip.side+'Hand'],r.wrist)&&
      same(actor.joints[clip.side+'Forearm'],r.elbow),'手臂预览与已测轨道不符')
  }
}

export function verifyArmCache(source,cache){
  const {clip,rows,track}=selectedLayer(source.native)
  const p=cache?.performance
  check(p&&p.track===track&&p.exchange===clip.exchange&&p.release===clip.lastHeld+1&&
    p.count===rows.length&&cache.frames.length===clip.duration,'请重新计算手臂预览')
  verifyPoseRows(cache.frames,clip,rows)
}

export function describePerformance(take,cache){
  if(!take.native?.active?.performance)return
  check(applicable(take.native)&&take.native.review,'请重新核对手臂轨道和实采记录')
  const {rows,clip,track}=selectedLayer(take.native)
  const round=n=>n.toFixed(2)
  for(const r of rows){
    const f=cache.frames[r.tick],s=clip.frames[r.tick]
    if(s.armActive)f.details.push('腕弯 '+round(r.before.bendDeg)+'° → '+round(r.both.bendDeg)+'°')
    if(s.fingers.active)f.details.push('指面移动 '+round(r.before.fingerStepMm)+' → '+round(r.both.fingerStepMm)+' 毫米')
  }
  cache.performance={exchange:clip.exchange,release:clip.lastHeld+1,count:rows.length,track}
}
