import type {Cast} from './kit.js'
import {actionDuration} from './document.js'
import {strikePoseTime} from './combat.js'

export type Footwork={
  /** 0 为原位，1 为落定。交接时两只脚可同时落定。 */
  left:number,right:number,stride?:number
  /** 连步时用左右各自的水平步幅倍率。load 从右侧 -1 到左侧 +1，blend 为髋部交接权重 0 至 1。 */
  transfer?:{left:number,right:number,load:number,blend:number}
}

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
  const strides:{index:number,left:boolean,start:number,plant:number,lift:number,end:number,stride:number,reach:number}[]=[]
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
    strides.push({index:i,left:lastLeft,stride:b.stride,reach:b.stride,start,plant:b.hit-.12*(b.hit-start),
      lift:b.hit+.21*(end-b.hit),end})
  }
  // 下一步先越过支撑脚，落地后才让上一只脚退开。两段间没有混合、
  // 指定同脚、经过移动或留出长停顿时仍按各自的完整起落采样。
  type Step=typeof strides[number]
  const joins:{a:Step,b:Step,start:number,end:number,middle:number}[]=[]
  for(const [i,b] of strides.entries()){
    const a=strides[i-1]
    if(!a||a.index+1!==b.index||a.left===b.left)continue
    const first=beats[a.index],next=beats[b.index],span=next.hit-first.hit
    if(first.end-next.start<.145||span<.37||span>.92)continue
    if(casts.some(c=>c.behavior&&'distance' in c.behavior&&c.targets?.includes(c.actors[0].id)&&
      c.start<next.hit&&c.start+c.behavior.duration>first.hit))continue
    // 先落的脚收短，为下一脚留出跨越余量。每段都从固定标记求值，回拖不积累误差。
    a.reach*=a.left?.73:.66
    const start=a.lift
    const end=next.hit
    const middle=start+(b.plant-start)*(b.left?.41:.64)
    joins.push({a,b,start,end,middle})
  }
  const smooth=(x:number)=>x*x*(3-2*x)
  const active=beats.some(b=>b.active)
  return (now:number):Footwork|undefined=>{
    if(!active)return
    for(const {a,b,start,end,middle} of joins){
      if(now<start||now>=end)continue
      const u=(now-start)/(end-start)
      const incoming=smooth(Math.min(1,(now-start)/(middle-start)))
      const outgoing=smooth(Math.max(0,Math.min(1,(b.plant-now)/(b.plant-middle))))
      return {left:b.left?incoming:outgoing,right:b.left?outgoing:incoming,
        stride:a.stride+(b.stride-a.stride)*smooth(u),
        transfer:{left:b.left?b.reach:a.reach,right:b.left?a.reach:b.reach,
          load:(b.left?1:-1)*(2*smooth(u)-1),
          blend:smooth(Math.min(1,u/.4))*smooth(Math.min(1,(1-u)/.23))}}
    }
    const step=strides.find(s=>now>s.start&&now<s.end)
    if(!step)return {left:0,right:0}
    const u=now<step.plant?(now-step.start)/(step.plant-step.start):
      now>step.lift?(step.end-now)/(step.end-step.lift):1
    const amount=smooth(u)
    const pose:Footwork={left:step.left?amount:0,right:step.left?0:amount,stride:step.stride}
    if(step.reach!==step.stride)pose.transfer={left:step.reach,right:step.reach,load:step.left?1:-1,blend:0}
    return pose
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
