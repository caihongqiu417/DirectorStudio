// This module needs no player, file access or external packages. Supply an
// immutable sampling of the final native arm before applying either layer.
import {sampleElbow} from '../wrist/elbow.mjs'
import {captureRelease,sampleRelease} from '../gripcheck/release.mjs'

const check=(test,message)=>{if(!test)throw Error(message)}
const point=p=>{
  const v=[p?.x,p?.y,p?.z]
  check(v.every(Number.isFinite),'缺少肩、肘或腕的世界坐标')
  return v
}
const add=(p,q)=>p.map((v,i)=>v+q[i])
const minus=(p,q)=>p.map((v,i)=>v-q[i])
const scale=(p,s)=>p.map(v=>v*s)
const dot=(p,q)=>p.reduce((n,v,i)=>n+v*q[i],0)
const length=p=>Math.hypot(...p)
const distance=(p,q)=>length(minus(p,q))
function direction(p){
  const size=length(p)
  check(size>1e-8,'肘弯方向不明确，请保留原动作')
  return scale(p,1/size)
}
const world=([x,y,z])=>({x,y,z})
const copyOK=copy=>typeof copy==='string'&&/^[\da-f]{64}$/.test(copy)

function fitElbow(samples,exchange,fps,lastHeld){
  const rig=samples.map(({arm})=>[point(arm.shoulder),point(arm.elbow),point(arm.wrist)])
  const jumps=[]
  for(let t=1;t<=lastHeld;t++){
    const [a,b,c]=rig[t], [,previous,hand]=rig[t-1]
    const reach=distance(a,b)+distance(b,c)
    if(distance(b,previous)>.125*reach&&distance(c,hand)<.04*reach)jumps.push(t)
  }
  const i=jumps.findIndex(t=>t>exchange)
  if(i<1)return []
  const lo=jumps[i-1],hi=jumps[i]
  if(hi-lo>.2*fps||hi>=lastHeld)return []
  const requests=[]
  for(let t=lo;t<hi;t++){
    const [a,b,c]=rig[t],axis=direction(minus(c,a))
    const center=add(a,scale(axis,dot(minus(b,a),axis)))
    const amount=(t-lo+1)/(hi-lo+1)
    const projected=minus(add(scale(rig[lo-1][1],1-amount),scale(rig[hi][1],amount)),center)
    const pole=direction(minus(projected,scale(axis,dot(projected,axis))))
    const target=add(center,scale(pole,distance(b,center)))
    const finger=direction(minus(point(samples[t].axisPoint),c))
    if(dot(direction(minus(c,target)),finger)<=dot(direction(minus(c,b)),finger))return []
    requests.push({tick:t,elbow:world(target)})
  }
  return requests
}

export function captureCombined({copy,fps,actor,side,cueId,exchange,lastHeld,samples,seconds=.25}){
  check(copyOK(copy)&&typeof actor==='string'&&actor&&['Right','Left'].includes(side)&&
    typeof cueId==='string'&&cueId,'工程、演员或交接手不匹配')
  check(Number.isInteger(exchange)&&Number.isInteger(lastHeld)&&exchange>0&&exchange<lastHeld&&
    Array.isArray(samples)&&samples.length>lastHeld+1&&samples.every((s,t)=>s.tick===t),'缺少交接前后的逐帧采样')
  const fingers=captureRelease({fps,lastHeld,joints:samples[lastHeld].fingers.joints,seconds})
  const requests=fitElbow(samples,exchange,fps,lastHeld)
  return {schema:'cine/arm-layer@1',copy,actor,side,cueId,fps,duration:samples.length,exchange,lastHeld,requests,fingers}
}

// identity comes from the host's current document. Never populate it from
// the saved layer. Disabling a layer means the host applies no overrides.
export function sampleCombined(plan,identity,sample,{enabled=true,occupied=false}={}){
  if(!enabled)return null
  check(plan?.schema==='cine/arm-layer@1'&&copyOK(identity?.copy)&&
    ['copy','fps','duration','actor','side','cueId','exchange','lastHeld'].every(k=>plan[k]===identity[k]),
    '当前工程与采样来源不同，请重新采样')
  check(plan.fingers?.fps===identity.fps&&plan.fingers.lastHeld===identity.lastHeld&&
    Array.isArray(plan.requests)&&plan.requests.every(r=>Number.isInteger(r.tick)&&r.tick>0&&r.tick<plan.lastHeld),
    '肘弯与松手轨道不兼容')
  const {tick,arm:expected,fingers}=sample
  check(Number.isInteger(tick)&&tick>=0&&tick<plan.duration,'不在作品区间内')
  const arm=sampleElbow(plan,identity.copy,tick,expected)
  const digits=sampleRelease(plan.fingers,tick,fingers?.joints,{occupied})
  return {tick,armActive:!!arm,...(arm?{expected:structuredClone(expected),arm}:{}),fingers:digits}
}
