export interface Point { x:number; y:number; z:number }
export interface Actor { id:number; pos:Point; velocity?:Point; yaw?:number }
export interface TravelPlan {
  mode:'dash'|'return'|'blink'
  duration:number
  range:number
  start?:number
  interruptAt?:number
}
export interface TravelQuery {
  ground?(x:number,z:number,time:number):number
  sweep?(actor:Actor,from:Point,to:Point,start:number,end:number):number
  canLand?(actor:Actor,at:Point,time:number):boolean
}
export type TravelTime = number | {frame:number;fps:number}
export type Aim = Point | {targetId:number}
type Event = {kind:'start'|'turn'|'arrive'|'blocked'|'interrupt';time:number}
export interface TravelState {
  pose:{pos:Point;yaw:number}
  velocity:Point
  distance:number
  events:Event[]
}
const zero=():Point=>({x:0,y:0,z:0})
const mix=(a:Point,b:Point,u:number):Point=>({
  x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,z:a.z+(b.z-a.z)*u
})
function drift(actor:Actor,t:number):Point {
  const v=actor.velocity??zero()
  return {x:actor.pos.x+v.x*t,y:actor.pos.y+v.y*t,z:actor.pos.z+v.z*t}
}
const length=(a:Point,b:Point)=>Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)
const smooth=(u:number)=>u*u*(3-2*u)
const angle=(a:number,b:number,u:number)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*smooth(u)
export function sampleTravel(plan:TravelPlan,actors:readonly Actor[],time:TravelTime,aim:Aim,query:TravelQuery={}):Record<number,TravelState> {
  const t=typeof time==='number'?time:time.frame/time.fps
  const start=plan.start??0, end=start+plan.duration, cut=plan.interruptAt??Infinity
  if(!Number.isFinite(t)||!Number.isFinite(end)||start<0||plan.duration<=0||plan.duration>120||
     !Number.isFinite(plan.range)||plan.range<0||Number.isNaN(cut)||cut<0||
     (typeof time!=='number'&&(!Number.isFinite(time.fps)||time.fps<=0||!Number.isInteger(time.frame)))) throw RangeError('Invalid travel timing or range')
  const result:Record<number,TravelState>={}
  for(const actor of actors){
    if(!Number.isSafeInteger(actor.id)||actor.id<=0||result[actor.id]) throw Error('Invalid actor ID')
    result[actor.id]={pose:{pos:drift(actor,Math.max(0,t)),yaw:actor.yaw??0},velocity:{...actor.velocity??zero()},distance:0,events:[]}
  }
  const caster=actors[0]
  if(!caster||t<start||cut<start)return result
  const state=result[caster.id], origin=drift(caster,start)
  const target='targetId' in aim?actors.find(a=>a.id===aim.targetId):undefined
  if('targetId' in aim&&!target)throw Error('Missing target')
  const goal=target?drift(target,start):aim as Point
  const dx=goal.x-origin.x,dz=goal.z-origin.z,span=Math.hypot(dx,dz)
  const scale=span?Math.min(1,plan.range/span):0
  const dest={x:origin.x+dx*scale,y:origin.y,z:origin.z+dz*scale}
  const heading=span&&scale?Math.atan2(dx,dz):state.pose.yaw
  const stop=Math.min(t,cut,end)
  state.events.push({kind:'start',time:start})
  state.pose.pos=origin
  state.velocity=zero()
  if(plan.mode==='blink'){
    state.pose.yaw=angle(state.pose.yaw,heading,(stop-start)/plan.duration)
    if(stop>=end){
      dest.y=query.ground?.(dest.x,dest.z,end)??(span?origin.y+(goal.y-origin.y)*scale:goal.y)
      const ok=query.canLand?.(caster,dest,end)??true
      if(ok){state.pose.pos=dest;state.distance=length(origin,dest)}
      state.events.push({kind:ok?'arrive':'blocked',time:end})
    }
  }else{
    const legs=plan.mode==='return'?2:1, duration=plan.duration/legs
    const count=Math.max(1,Math.ceil(duration*120))
    for(let leg=0;leg<legs;leg++){
      const begin=start+leg*duration
      if(stop<begin)break
      const from={...state.pose.pos},to=leg?origin:dest
      const initialYaw=state.pose.yaw
      const face=length(from,to)>1e-9?Math.atan2(to.x-from.x,to.z-from.z):initialYaw
      if(leg)state.events.push({kind:'turn',time:begin})
      for(let i=0;i<count;i++){
        const a=begin+duration*i/count,b=begin+duration*(i+1)/count
        const prev=state.pose.pos,next=mix(from,to,smooth((i+1)/count))
        next.y=query.ground?.(next.x,next.z,b)??next.y
        const fraction=query.sweep?.(caster,prev,next,a,b)??1
        if(!(fraction>=0&&fraction<=1))throw Error('Invalid sweep fraction')
        const u=Math.min(1,Math.max(0,(stop-a)/(b-a)))
        const pos=mix(prev,next,Math.min(fraction,u))
        state.distance+=length(prev,pos)
        state.pose.pos=pos
        state.pose.yaw=angle(initialYaw,face,Math.min(1,(stop-begin)/(duration*.35)))
        if(fraction<1&&u>=fraction){
          state.pose.yaw=angle(initialYaw,face,Math.min(1,(a+(b-a)*fraction-begin)/(duration*.35)))
          state.events.push({kind:'blocked',time:a+(b-a)*fraction})
          state.velocity=zero()
          break
        }
        state.velocity={x:(next.x-prev.x)/(b-a),y:(next.y-prev.y)/(b-a),z:(next.z-prev.z)/(b-a)}
        if(stop<b)break
      }
    }
    if(stop>=end){
      state.velocity=zero()
      if(length(state.pose.pos,plan.mode==='return'?origin:{...dest,y:state.pose.pos.y})<1e-7)
        state.events.push({kind:'arrive',time:end})
    }
  }
  if(cut<end&&t>=cut){state.velocity=zero();state.events.push({kind:'interrupt',time:cut})}
  return result
}
