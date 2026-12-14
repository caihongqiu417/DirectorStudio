import {add,dist,sub,inv,rotate} from '../../../actors/math.mjs'
import {segmentGap} from '../recheck/fit/gap.mjs'
import {steps,footPath,supported,sides} from '../step/path.mjs'
import {optionsFor as swingOptions,strongest,clearance,judge} from '../step/index.mjs'

const depth=x=>Math.max(0,-x*1000)
const max=xs=>xs.reduce((a,x)=>Math.max(a,x),0)
const pair=(c,id)=>c.a===id||c.b===id
const horizontal=(a,b)=>1000*Math.hypot(a[0]-b[0],a[2]-b[2])
export const optionsFor=take=>swingOptions(take).map(opt=>({...opt,action:'stepfit',
  label:'贴坡 · 缩短脚掌擦碰',
  note:'先算一次摆动脚推箱，再按新箱面复核另一只脚。只保留穿入峰值与擦碰帧数都减少的试拍。'}))

function measure(take,{id,boxId},open,progress,observe){
  const rig=take.systems.actors.tracks[id].rig,specs=take.systems.rigid.proxies.filter(p=>p.actor===id)
  const timeline=open(take)
  const boxes=[],rows=[],points=[]
  try{
    for(let t=0;t<timeline.length;t++){
      if(t%24===0)progress(t)
      const f=timeline.at(t)
      observe?.(take,f)
      const {rigid,environment,cloth}=f.channels
      const box=f.bodies.find(b=>b.id===boxId)?.proxies?.[0]
      if(box?.kind!=='box')throw Error('需要实际求解的单盒道具')
      boxes.push(box)
      const actor=f.actors.find(a=>a.id===id)
      const feet={}
      for(const side of sides){
        const spec=specs.find(b=>b.joint===side+'Shin')
        const [k,a,b]=['Shin','Foot','Toes'].map(s=>actor.joints[side+s])
        const foot=rigid.proxies.find(p=>p.actor===id&&p.joint===side+'Foot')
        const calf=rigid.proxies.find(p=>p.id===spec.id)
        const toe=add(foot.position,rotate(foot.rotation,rotate(inv(actor.rotations[side+'Foot']),sub(b,a))))
        feet[side]={heel:foot.position,toe}
        const half=dist(k,a)*.5
        const end=y=>add(calf.position,rotate(calf.rotation,[0,y,0]))
        const calfGap=(u,v)=>depth(segmentGap(u,v,spec.radius,spec.radius,box))
        points.push({tick:t,side,sole:depth(segmentGap(a,b,rig.heel,rig.toe,box)),shin:calfGap(k,a),
          actual:calfGap(end(-half),end(2*(spec.halfHeight??half)-half)),heelError:foot.error*1000})
      }
      const contact=rigid.contacts.some(c=>pair(c,boxId)&&c.impulse>1e-7&&specs.some(p=>pair(c,p.id)))
      const water=environment?.contacts?.filter(c=>c.kind==='water')??[]
      const wet=water.some(c=>c.body===boxId)
      const other=JSON.stringify([rigid.joints?.map(j=>j.value),cloth?.items?.map(c=>c.vertices),water.some(c=>c.actor===id)])
      rows.push({feet,contact,other,wet,wave:1000*(environment?.surfaces?.find(s=>s.kind==='water')?.peak??0)})
    }
  }finally{timeline.dispose()}
  const worst=key=>{
    const p=points.reduce((a,b)=>a[key]>=b[key]?a:b)
    return {tick:p.tick,side:p.side,depth:p[key]}
  }
  const drift=k=>max(take.metadata.grade.supports.map(({start,end,side})=>
    max(rows.slice(start,end+1).map(row=>horizontal(rows[start].feet[side][k],row.feet[side][k])))))
  const contacts=points.filter(p=>p.sole>0).map(({tick,side,sole})=>({tick,side,sole}))
  const count=mm=>new Set(contacts.filter(p=>p.sole>mm).map(p=>p.tick)).size
  const stats={sole:worst('sole'),shin:worst('shin'),actual:worst('actual'),contacts,
    heelError:worst('heelError').depth,drift:drift('heel'),toeDrift:drift('toe'),hit:rows.some(r=>r.contact),
    over1:count(1),over5:count(5),overHalf:count(.5),overAny:count(0),boxWet:rows.filter(r=>r.wet).length,
    energy:points.reduce((s,p)=>s+p.sole*p.sole,0)}
  return {boxes,rows,stats}
}

export function judgeFit(a,b,pathMm,changed,waveMm){
  const reasons=judge(a,b,pathMm,changed)
  if(b.over1>=a.over1)reasons.push('超过 1 毫米的擦碰帧没有减少')
  if(b.actual.depth>a.actual.depth+.1)reasons.push('受力后的小腿碰撞体穿入增加超过 0.1 毫米')
  if(b.toeDrift>a.toeDrift+.1)reasons.push('支撑脚尖滑动增加')
  if(pathMm>50&&pathMm<=100)reasons.push('箱子同帧偏移超过 5 厘米')
  if(b.boxWet!==a.boxWet||waveMm>3)reasons.push('箱子触水帧数或水波变化超出试拍范围')
  return reasons
}

// Offset the centre of the first correction by a short time, never over a
// support boundary. The next contact is recomputed from the resulting boxes.
export function windows(events,first,delay,supports,length){
  const list=first?events.filter(e=>e.side!==first[0].side&&e.t>first.at(-1).t):events
  const group=strongest(list.filter(e=>e.start<-.001))
  if(first||!group.length)return group
  const shifted=group.map(e=>({...e,t:e.t+delay}))
  if(shifted.some(e=>e.t>=length||Array.from({length:delay+1},(_,d)=>e.t-d).some(t=>supported(supports,t,e.side))))return []
  return shifted
}

export function tryStepFit(source,{id,boxId},open,report=()=>{},observe){
  if(!optionsFor(source).some(o=>o.id===id&&o.boxId===boxId))throw Error('请选择已绑定腿脚的演员与独立箱体')
  const opt={id,boxId},attempts=[]
  let pass=0
  const solve=(t,watch)=>{
    pass++
    return measure(t,opt,open,tick=>report(pass,tick),watch)
  }
  const initial=solve(source)
  const before=initial.stats
  const {supports}=source.metadata.grade
  const group=windows(steps(source,opt,initial.boxes),null,Math.max(1,Math.round(source.fps/24)),supports,source.frames.length)
  if(!group.length)return {before,note:'没有可缩短的摆动脚擦碰，保留当前镜头。'}
  function trial(base,events,move,previous=[]){
    const settings={move,seconds:1/12}
    const action={side:events[0].side,centres:events.map(e=>e.t),settings}
    const changes=[...previous,action]
    let project,geometry
    try{
      const step=footPath(base,opt,events,settings)
      geometry=clearance(base,step.project,opt,step.edits)
      if(geometry.lengthMM>.001||geometry.floorMM>.01||geometry.deltaMM*base.fps>450)
        throw Error('骨长、地形或帧间变化超出试拍范围')
      project=step.project
    }catch(e){
      attempts.push({changes,geometry,rejected:[e.message]})
      return
    }
    const result=solve(project,observe)
    const pathMm=max(result.boxes.map((b,i)=>1000*dist(b.position,initial.boxes[i].position)))
    const waveMm=max(result.rows.map((r,i)=>Math.abs(r.wave-initial.rows[i].wave)))
    const changed=result.rows.some((r,i)=>r.other!==initial.rows[i].other)
    const after=result.stats
    const rejected=judgeFit(before,after,pathMm,changed,waveMm)
    attempts.push({changes,geometry,pathMm,waveMm,...after,rejected})
    return {project,changes,after,rejected,pathMm,waveMm,boxes:result.boxes}
  }
  const offer=({project,changes,after,pathMm,waveMm})=>{
    project.metadata.stepAdjustment={strategy:'stepfit',id,boxId,before,after,pathMm,waveMm,changes,attempts}
    return {project,note:'脚掌最大穿入 '+before.sole.depth.toFixed(2)+' → '+after.sole.depth.toFixed(2)+
      ' 毫米。超过 1 毫米的帧数 '+before.over1+' → '+after.over1+'。箱子同帧最大偏移 '+pathMm.toFixed(2)+' 毫米。'}
  }
  for(const move of [.65,.3]){
    const first=trial(source,group,move)
    if(!first)continue
    if(!first.rejected.length)return offer(first)
    if(first.after.sole.depth>=before.sole.depth)continue
    const next=windows(steps(first.project,opt,first.boxes),group,0,supports,source.frames.length)
    if(next.length){
      const second=trial(first.project,next,1.25,first.changes)
      if(second&&!second.rejected.length)return offer(second)
    }
  }
  return {before,attempts,note:'候选未同时改善峰值与时长，保留当前镜头。'}
}
