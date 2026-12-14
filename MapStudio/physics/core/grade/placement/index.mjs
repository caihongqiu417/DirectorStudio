// Knee motion along the intersection circle of two fixed-length bones.
// Samples and collision boxes are in world metres. No engine objects needed.
import {add,sub,len,mul,unit,dist,axisAngle,rotate} from '../../../actors/math.mjs'
import {rotatedLegs} from '../legs.mjs'
import {segmentGap} from '../recheck/fit/gap.mjs'

const check=(ok,s)=>{if(!ok)throw Error(s)}
const sides=['Left','Right']
const rad=Math.PI/180
const same=(a,b)=>a?.length===b?.length&&a.every((v,i)=>Math.abs(v-b[i])<1e-7)
const triplet=(j,side)=>['Thigh','Shin','Foot'].map(k=>j[side+k])
const footKeys=side=>['Thigh','Shin','Foot','Toes'].map(k=>side+k)
const qstep=(u,v)=>axisAngle(unit(u),v)
const spin=(point,origin,rotation)=>add(origin,rotate(rotation,sub(point,origin)))

export function extract(frame,{id,boxId}){
  const actor=frame.actors.find(a=>a.id===id)
  const body=frame.bodies.find(b=>b.id===boxId)
  check(actor&&body?.proxies?.length===1&&body.proxies[0].kind==='box','需要同一演员和实际求解的单盒道具')
  const {position,rotation,size}=body.proxies[0]
  const rigid=frame.channels.rigid
  const legs={}
  for(const side of sides){
    const [hip,knee,ankle]=triplet(actor.joints,side)
    const q=rigid.proxies.find(p=>p.actor===id&&p.joint===side+'Shin')
    check(q&&hip&&knee&&ankle,'找不到小腿刚体或完整腿骨')
    const arm=rotate(q.rotation,[0,dist(knee,ankle)/2,0])
    const hit=rigid.contacts.find(c=>[c.a,c.b].includes(q.id)&&[c.a,c.b].includes(boxId))
    legs[side]={hip,knee,ankle,actualKnee:sub(q.position,arm),actualAnkle:add(q.position,arm),
      impulse:hit?.impulse??0,touch:!!hit?.atEnd}
  }
  return structuredClone({tick:frame.tick,box:{position,rotation,size},legs})
}

function possible(row,side,radius,opts,active){
  const {hip,knee,ankle,actualKnee,touch,impulse}=row.legs[side]
  const axis=sub(ankle,hip)
  check(len(axis)>1e-6,'髋踝重合，无法保持原腿长')
  const gap=p=>segmentGap(p,ankle,radius,radius,row.box)*1000
  const before=gap(knee)
  const reach=active?Math.floor(opts.maxDegrees/opts.increment):0
  const nodes=[]
  for(let k=-reach;k<=reach;k++){
    const degrees=k*opts.increment
    const q=qstep(axis,degrees*rad)
    const p=k?spin(knee,hip,q):knee
    const correction=mul(sub(p,knee),1000)
    const change=len(correction)
    if(change>opts.maxShiftMM||k&&change<1e-4)continue
    const after=k?gap(p):before
    if(after<Math.min(before,0)-1e-6)continue
    // A shove may finish between ticks. Keep any real release distance, but
    // also bound the extra separation introduced during the release tick.
    if(impulse>1e-7&&after>Math.max(0,before)+opts.contactSlackMM)continue
    const residual=Math.max(0,Math.min(opts.clearanceMM,Math.max(0,before))-after)
    const proxyError=1000*dist(p,actualKnee)
    const separate=touch?Math.max(0,after-Math.max(0,before)-1):0
    const cost=1800*residual**2+change**2+.08*proxyError**2+6*separate**2
    nodes.push({correction,degrees,point:p,before,after,proxyError,change,cost})
  }
  return nodes
}

function search(rows,side,radius,opts){
  const active=new Set()
  for(const row of rows){
    const {knee,ankle}=row.legs[side]
    if(segmentGap(knee,ankle,radius,radius,row.box)>=0)continue
    for(let j=-opts.pad;j<=opts.pad;j++)active.add(row.tick+j)
  }
  let prior
  for(const row of rows){
    const next=[]
    for(const n of possible(row,side,radius,opts,active.has(row.tick))){
      let best=prior?Infinity:0,prev
      if(prior)for(const p of prior){
        const variation=dist(p.correction,n.correction)
        if(variation>opts.stepMM+1e-7||p.total>=best)continue
        const total=p.total+4*variation**2
        if(total<best){best=total;prev=p}
      }
      if(Number.isFinite(best))next.push({...n,total:best+n.cost,prev})
    }
    check(next.length,'没有可达的膝盖轨迹')
    prior=next
  }
  const result=[]
  for(let node=prior.reduce((a,b)=>a.total<=b.total?a:b);node;node=node.prev){
    const {point,degrees,before,after,change,proxyError}=node
    result.unshift({point,degrees,before,after,change,proxyError})
  }
  return result
}

export function planPlacement(samples,{id,boxId,radii,fps,maxDegrees=18,increment=.5,maxShiftMM=32,
  maxSpeed=.24,clearanceMM=.1,blendSeconds=.25,contactSlackMM=Number.MAX_SAFE_INTEGER}){
  check(samples.length&&samples.every((s,i)=>s.tick===i)&&id&&boxId,'请从第 0 帧连续采样')
  check([fps,maxDegrees,increment,maxShiftMM,maxSpeed,blendSeconds,...sides.map(s=>radii?.[s])].every(v=>Number.isFinite(v)&&v>0)
    &&maxDegrees<=40&&maxDegrees/increment<=120&&Number.isFinite(clearanceMM)&&clearanceMM>=0,'膝关节搜索参数无效')
  check(Number.isFinite(contactSlackMM)&&contactSlackMM>=0,'接触允许间隙无效')
  const opts={maxDegrees,increment,maxShiftMM,stepMM:1000*maxSpeed/fps,pad:Math.ceil(blendSeconds*fps),clearanceMM,contactSlackMM}
  const legs=Object.fromEntries(sides.map(side=>[side,search(samples,side,radii[side],opts)]))
  return {id,boxId,fps,radii,opts,legs,samples:structuredClone(samples)}
}

export function pose(actor,layer,tick,strength=1){
  check(actor.id===layer.id,'演员已改变')
  check(Number.isFinite(strength)&&strength>=0&&strength<=1,'膝盖调整量超出范围')
  const j=actor.joints,output={...actor,joints:{...j}}
  if(actor.rotations)output.rotations={...actor.rotations}
  for(const side of sides){
    const prior=layer.samples[tick].legs[side]
    const [a,b,c]=triplet(j,side)
    check(same(a,prior.hip)&&same(b,prior.knee)&&same(c,prior.ankle),'腿部轨道已变，请重新求解')
    const p=layer.legs[side][tick]
    if(!p.degrees||!strength)continue
    output.joints[side+'Shin']=spin(b,a,qstep(sub(c,a),p.degrees*strength*rad))
    if(actor.rotations){
      const next=rotatedLegs(actor,output.joints)
      for(const key of footKeys(side).slice(0,2))if(next[key])output.rotations[key]=next[key]
    }
  }
  return output
}

export function displayFrame(frame,layer){
  if(!layer)return frame
  const live=extract(frame,layer),old=layer.samples[frame.tick]
  check(old&&['position','rotation','size'].every(k=>same(live.box[k],old.box[k])),'箱体已变，请重新求解')
  for(const side of sides){
    const a=live.legs[side],b=old.legs[side]
    check(same(a.actualKnee,b.actualKnee)&&same(a.actualAnkle,b.actualAnkle)&&a.touch===b.touch&&
      Math.abs(a.impulse-b.impulse)<1e-7,'小腿受力状态已变，请重新求解')
  }
  return {...frame,actors:frame.actors.map(a=>a.id===layer.id?pose(a,layer,frame.tick):a)}
}

export function motionCandidate(source,layer,strength=1){
  const result=structuredClone(source)
  check(result.frames.length===layer.samples.length,'镜头长度不符')
  for(const [tick,frame] of result.frames.entries()){
    check(frame.actors.some(a=>a.id===layer.id),'找不到对应演员')
    frame.actors=frame.actors.map(a=>a.id===layer.id?pose(a,layer,tick,strength):a)
  }
  return result
}
