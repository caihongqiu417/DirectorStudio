import type {Cast} from './kit.js'
import {actionDuration} from './document.js'
import {strikePoseTime} from './combat.js'

export type Footwork={left:number,right:number,stride?:number}

// Each weight transfer has its own plant interval. Adjacent swings meet on
// double support, even when recovery is interrupted or the contact misses.
export function planSteps(casts:readonly Cast[],fps:number){
  const beats=casts.filter(c=>!c.passive).map(c=>{
    const s=c.skill
    const hit=Math.ceil((c.start+s.release)*fps-1e-8)/fps
    return {start:c.start,end:c.start+actionDuration(s),hit,
      active:!!(s.melee&&!s.spin&&!s.animation&&s.action==='sweep'),left:s.hand==='left',
      step:s.expression?.step??'auto',stride:s.expression?.stride??1}
  })
  const strides:{left:boolean,start:number,plant:number,lift:number,end:number,stride:number}[]=[]
  let lastLeft:boolean|undefined
  for(const [i,b] of beats.entries()){
    if(!b.active){lastLeft=undefined;continue}
    const prev=beats[i-1],next=beats[i+1]
    if(!prev||prev.end+.16<b.start)lastLeft=undefined
    if(b.step==='stay')continue
    const start=Math.max(b.start+.03,b.hit-.32,prev?.active?prev.hit+.55*(b.hit-prev.hit):0)
    const end=Math.min(b.end-.02,b.hit+.39,next?.active?b.hit+.55*(next.hit-b.hit):next?.start??Infinity)
    if(start>=b.hit||end<=b.hit)continue
    lastLeft=b.step==='auto'?(lastLeft===undefined?b.left:!lastLeft):b.step==='left'
    strides.push({left:lastLeft,stride:b.stride,start,plant:b.hit-.12*(b.hit-start),
      lift:b.hit+.21*(end-b.hit),end})
  }
  const active=beats.some(b=>b.active)
  return (now:number):Footwork|undefined=>{
    if(!active)return
    const step=strides.find(s=>now>s.start&&now<s.end)
    if(!step)return {left:0,right:0}
    const u=now<step.plant?(now-step.start)/(step.plant-step.start):
      now>step.lift?(step.end-now)/(step.end-step.lift):1
    const amount=u*u*(3-2*u)
    return {left:step.left?amount:0,right:step.left?0:amount,stride:step.stride}
  }
}

/** Visual seconds only. A moving actor prepares the next gesture before settling.
 * Source contacts, world travel and interruption windows always use sequence seconds. */
export function gestureTime(cast:Cast,now:number,fps:number,lead=0){
  const s=cast.skill,t=now-cast.start
  if(!s.melee||s.animation)return t
  // Advance the preparation only. Keep the contact at the original world frame.
  const at=strikePoseTime(s,cast.start,t,fps,lead)
  const elapsed=at-s.release
  // Hold the open silhouette during loading. The last part of the arc crosses
  // the target briskly, without moving the attack to an earlier frame.
  if(elapsed<0){
    const u=at/s.release
    return at*(1-.64*u*(1-u))
  }
  if(!cast.contacts.some(h=>h.target>0&&!h.immune&&!h.secondary))return at
  const span=Math.min(.27,actionDuration(s)-s.release)
  if(elapsed>=span)return at
  // Ease out of compression, then return to authored recovery time without a jump.
  const weight=s.power*(s.expression?.weight??1)
  const dwell=Math.min(span*.3,.032*weight)
  const phase=Math.max(0,(elapsed-dwell)/(span-dwell))
  return s.release+span*phase*(1+.47*(1-phase)**2)
}

/** The same entry path works for any approach, pass-through or return.
 * An unreachable motion has no moving actor and cannot contribute a lead. */
export function leadTime(movement:Cast|undefined,next:Cast|undefined){
  if(!movement?.behavior||!next?.skill.melee||next.skill.animation||
    !movement.targets?.includes(movement.actors[0].id)||!('distance' in movement.behavior))return 0
  const span=movement.behavior.duration
  const gap=next.start-(movement.start+span)
  if(gap< -1e-6||gap>.08)return 0
  return Math.min(span*.7,next.skill.release*.9)
}
