import type {Skill,Point,Entity} from './model.js'
import {actionDuration} from './document.js'

/** 可接招时刻相对起势。只缩短允许打断的收势，保留连发、腾空和外部动捕。 */
export function chainTime(s:Skill,next?:Skill){
  const end=actionDuration(s)
  if(s.animation||s.spin||s.action==='leap')return end
  const released=s.release+(s.count-1)*s.interval
  if(s.melee)return Math.min(end,Math.max(released,s.melee.chain))
  if(next?.melee)return Math.min(end,released+Math.min(.16,s.recovery*.5))
  return end
}

export function nearestOpponent(actors:Entity[],aim?:Point,reach=Infinity){
  const caster=actors[0]
  if(!caster)return
  const p=caster.pos
  let best:Entity|undefined,range=Infinity
  for(const a of actors){
    if(a.team===caster.team)continue
    const dx=a.pos.x-p.x,dz=a.pos.z-p.z,d=Math.hypot(dx,dz)
    if(d>reach+a.radius||a.pos.y-p.y>caster.height||p.y-a.pos.y>a.height)continue
    if(aim){
      const x=aim.x-p.x,z=aim.z-p.z
      if((x||z?dx*x+dz*z:dz)<.17364817766693041*d*(Math.hypot(x,z)||1))continue
    }
    if(!best||d<range||d===range&&a.id<best.id){best=a;range=d}
  }
  return best
}

/** 只有接近战的前冲采用目标停距。移动上限由原位移节点控制。 */
/** Preferred centre spacing for the next performance, in metres. */
export function meleeGap(caster:Entity,foe:Entity,follow:Skill){
  return Math.max(caster.radius+foe.radius,Math.min(1.58*caster.height/1.7,follow.area+foe.radius*.45))
}
export function approach(actors:Entity[],follow:Skill){
  const foe=nearestOpponent(actors)
  if(!foe)return
  const p=actors[0].pos,q=foe.pos,d=Math.hypot(q.x-p.x,q.z-p.z)
  const gap=meleeGap(actors[0],foe,follow)
  const k=d>gap?1-gap/d:0
  return {x:p.x+(q.x-p.x)*k,y:p.y,z:p.z+(q.z-p.z)*k}
}

/** 作品帧可能跨过接触瞬间。两侧分段映射到第一个读到接触的画格，事件本身仍按秒调度。 */
export function strikePoseTime(s:Skill,start:number,local:number,fps:number,lead=0){
  if(!s.melee||s.animation||!Number.isFinite(fps)||fps<=0)return local
  const end=actionDuration(s)
  const frame=Math.ceil((start+s.release)*fps-1e-8)/fps-start
  if(local>=end||frame>=end||frame<=0)return local
  return local<frame?s.release*Math.max(0,local+lead)/(frame+lead):s.release+(local-frame)*(end-s.release)/(end-frame)
}
