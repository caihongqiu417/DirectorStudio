import {captureRelease,sampleRelease} from '../gripcheck/release.mjs'

const requireValue=(ok,why)=>{if(!ok)throw Error(why)}

// Accept a full native take, independent of the host engine. A new contact
// cancels the remainder of the easing window, even if the hand is free again.
export function compileRelease({copy,actor,side,cueId,exchange,lastHeld,fps,seconds=.25},samples){
  requireValue(/^[a-f0-9]{64}$/.test(copy)&&typeof actor==='string'&&actor&&['Left','Right'].includes(side)&&
    typeof cueId==='string'&&cueId,'缺少作品、演员、手别或交接标识')
  const duration=samples?.length
  requireValue(Array.isArray(samples)&&Number.isInteger(exchange)&&exchange>=0&&Number.isInteger(lastHeld)&&
    exchange<lastHeld&&lastHeld+1<duration&&samples.every((r,t)=>r.tick===t&&typeof r.occupied==='boolean'),
    '请提供包含手部占用状态的连续采样')
  requireValue(samples[lastHeld].occupied&&!samples[lastHeld+1].occupied,'没有确认松手边界')
  const joints=samples[lastHeld].joints
  const release=captureRelease({fps,lastHeld,seconds,joints})
  let interrupted=false
  const frames=samples.map(({tick,joints,occupied})=>{
    if(tick>lastHeld&&occupied)interrupted=true
    const fingers=sampleRelease(release,tick,joints,{occupied:occupied||interrupted})
    return {tick,armActive:false,fingers}
  })
  return {schema:'cine/arm-track@1',copy,actor,side,cueId,exchange,lastHeld,fps,duration,frames}
}

export function fromCapture(copy,doc,states,cueId,seconds=.25){
  const cues=doc.handoffs?.filter(h=>h.id===cueId)
  const cue=cues?.[0]
  requireValue(cues?.length===1&&cue.missOnPurpose&&cue.carryEnd>cue.frame&&doc.duration===states.length&&
    states[cue.carryEnd-1]?.row.owner===cue.giver,'交接与采样不符')
  const samples=states.map(({row,fingers,arm})=>{
    const hand=row.hands.find(h=>h.actor===cue.giver&&h.hand===cue.giverHand)
    requireValue(hand&&['x','y','z'].every(k=>hand.wrist[k]===arm.wrist[k])&&
      ['x','y','z','w'].every(k=>hand.rotation[k]===arm.wristRotation[k]),'指骨采样与递出手不符')
    const occupied=!!row.owner||!!fingers.active
    return {tick:row.tick,occupied,joints:fingers.joints}
  })
  return compileRelease({copy,actor:cue.giver,side:cue.giverHand,cueId:cue.id,
    exchange:cue.frame,lastHeld:cue.carryEnd-1,fps:doc.fps,seconds},samples)
}
