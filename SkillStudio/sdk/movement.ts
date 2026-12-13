import {sampleTravel} from '../contrib/movement/index.js'
import type {Entity,Point} from './model.js'
import type {Cast} from './kit.js'

export type Movement={
  kind:'dash'|'return'|'blink'|'launch'|'push'
  distance:number
  duration:number
  height:number
}
type Pose={id:number;pos:Point;active:boolean}

const arc=(height:number,u:number)=>4*height*u*(1-u)

/** On the first displayed contact frame the target is still at takeoff.
 * Keep the authored landing time, including while scrubbing. Apply offsetY
 * to the rendered rig only. Simultaneous paths retain their individual times. */
export function sampleLift(casts:readonly Cast[],target:number,now:number,fps:number){
  let offsetY=0
  let pose:{time:number,duration:number,height:number}|undefined
  for(const c of casts){
    const b=c.behavior,raw=now-c.start
    if(b?.kind!=='launch'||raw<0||raw>=b.duration+.22||!c.targets?.includes(target))continue
    const {height,duration}=b
    let time=raw
    if(raw<duration&&fps>0&&Number.isFinite(fps)){
      const lag=Math.max(0,Math.ceil(c.start*fps-1e-8)/fps-c.start)
      if(lag>1e-9&&lag<duration){
        time=Math.max(0,raw-lag)*duration/(duration-lag)
        offsetY+=arc(height,time/duration)-arc(height,raw/duration)
      }
    }
    pose={time,duration,height}
  }
  return {offsetY,pose}
}

/** 从起动时静态脚底快照取样，距离和高度用米，时间用绝对秒。
 * 只返回受影响的角色。窗前保持原位，窗后保持落点，不再叠加输入速度。
 * 击飞、推移未传 targets 时选最近的可用对手，空数组表示未命中。 */
export function sampleMovement(move:Movement,actors:Entity[],aim:Point,start:number,time:number,targets?:number[]):Pose[]{
  return sampleKinematics(move,actors,aim,start,time,targets).map(({id,pos,active})=>({id,pos,active}))
}

/** velocity 是本段世界速度，distance 只累计脚底水平路程，折返两程均计入。 */
export function sampleKinematics(move:Movement,actors:Entity[],aim:Point,start:number,time:number,targets?:number[])
  :(Pose&{velocity:Point;distance:number})[]{
  const {kind,duration,distance,height}=move,end=start+duration
  if(![start,time,end,duration,distance,height,aim.x,aim.y,aim.z].every(Number.isFinite)||
     start<0||duration<=0||duration>120||distance<0||height<0)throw RangeError('请检查位移时长、距离、高度和目标')
  const caster=actors[0]
  if(!caster)return []
  // 对齐十进制时间与整数帧换算时的浮点误差，例如 0.1 + 0.2。
  const t=time+1e-9>=end?end:time+1e-9>=start?Math.max(start,time):time
  const active=t>=start&&t<end
  if(kind==='dash'||kind==='return'||kind==='blink'){
    const {id,pos}=caster
    const states=sampleTravel({mode:kind,start,duration,range:distance},[{id,pos}],t,{...aim,y:pos.y})
    const state=states[id]
    return [{id,pos:state.pose.pos,active,velocity:state.velocity,distance:state.distance}]
  }
  if(kind!=='push'&&kind!=='launch')throw Error('未知的位移类型')
  const selected=targets===undefined?undefined:new Set(targets)
  const affected=actors.filter(a=>a.team!==caster.team&&!a.immune&&(!selected||selected.has(a.id)))
  if(!selected){
    const range=(a:Entity)=>Math.hypot(a.pos.x-caster.pos.x,a.pos.z-caster.pos.z)
    affected.sort((a,b)=>range(a)-range(b)||a.id-b.id)
    affected.splice(1)
  }
  const u=t>=end?1:Math.max(0,(t-start)/duration)
  const travel=distance*(kind==='push'?u*(2-u):u)
  const lift=kind==='launch'?arc(height,u):0
  const speed=active?distance/duration*(kind==='push'?2*(1-u):1):0
  const vertical=active&&kind==='launch'?4*height*(1-2*u)/duration:0
  return affected.map(({id,pos})=>{
    let dx=pos.x-caster.pos.x,dz=pos.z-caster.pos.z
    if(dx===0&&dz===0){dx=aim.x-caster.pos.x;dz=aim.z-caster.pos.z}
    if(dx===0&&dz===0)dz=1
    const size=Math.hypot(dx,dz),scale=travel/size
    const velocity={x:speed?dx/size*speed:0,y:vertical,z:speed?dz/size*speed:0}
    return {id,pos:{x:pos.x+dx*scale,y:pos.y+lift,z:pos.z+dz*scale},active,velocity,distance:travel}
  })
}
