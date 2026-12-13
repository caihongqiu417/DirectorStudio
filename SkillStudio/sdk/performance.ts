import type {Cast} from './kit.js'
import {actionDuration} from './document.js'
import {strikePoseTime} from './combat.js'

/** Visual seconds only. A moving actor prepares the next gesture before settling.
 * Source contacts, world travel and interruption windows always use sequence seconds. */
export function gestureTime(cast:Cast,now:number,fps:number,lead=0){
  const s=cast.skill,t=now-cast.start
  if(!s.melee||s.animation)return t
  // Advance the preparation only. Keep the contact at the original world frame.
  const at=strikePoseTime(s,cast.start,t,fps,lead)
  const elapsed=at-s.release
  if(elapsed<=0||!cast.contacts.some(h=>h.target>0&&!h.immune&&!h.secondary))return at
  const span=Math.min(.27,actionDuration(s)-s.release)
  if(elapsed>=span)return at
  // Ease out of compression, then return to authored recovery time without a jump.
  const weight=s.power*(s.expression?.weight??1)
  const dwell=Math.min(span*.42,.045*weight)
  const phase=Math.max(0,(elapsed-dwell)/(span-dwell))
  return s.release+span*phase*phase*(2-phase)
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
