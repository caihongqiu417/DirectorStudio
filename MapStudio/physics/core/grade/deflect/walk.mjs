import {add,mul,sub,dot,len,unit,dist,flat,ease,clamp} from '../../../actors/math.mjs'
import {projectFloor} from '../recheck/fit/case.mjs'
import {rotatedLegs} from '../legs.mjs'
import {floorLoop} from '../recouple/substep.mjs'

const sides=['Left','Right']
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const lift=(p,v)=>add(p,[0,v,0])
const ramp=(t,a,b)=>ease(clamp((t-a)/(b-a)))
const along=(u,n)=>sub(u,mul(n,dot(u,n)))

// Move the next foothold first, then let the torso follow while the prior
// planted foot remains fixed. The support intervals belong to the shot.
export function transfers(source,plan,{approach=0,release=0,delay=0,returnPart=0,open=0,plantMM}={}){
  const {supports}=source.metadata.grade
  const {side,tick}=plan
  const planted=supports.find(w=>w.side!==side&&w.start<=tick&&w.end>=tick)
  check(planted,'受力时没有另一脚承重')
  const swing=supports.find(w=>w.side===side&&w.start>planted.end)
  const follow=supports.find(w=>w.side!==side&&w.start>swing?.end)
  check(swing&&follow,'受力后没有完整落脚时段')
  const change=planted.end+delay
  check(change<swing.start&&change>=tick,'离箱调整不能跳过落脚')
  const first=supports.filter(w=>w.end<planted.start).slice(-3)[0]?.end??0
  check(first<planted.start&&planted.end<follow.start&&swing.end-1>change&&
    (!returnPart||follow.end<source.frames.length-1),'承重之前或收势没有足够动作')
  const torso=(t)=>approach*ramp(t,first,planted.start)+release*ramp(t,change,swing.end-1)
    -(approach+release)*returnPart*ramp(t,follow.end,source.frames.length-1)
  const out=source.frames.map((_,t)=>({torso:torso(t)}))
  for(const s of sides){
    const stance=supports.filter(w=>w.side===s)
    const next=s===side?swing:follow
    const points=[[0,0]]
    for(const {start,end} of stance){
      let target=approach*ramp((start+Math.min(end,planted.start))/2,first,planted.start)
      if(start>=next.start)target=approach+release
      if(start>follow.end)target*=(1-returnPart)
      points.push([start,target],[end,target])
    }
    points.push([source.frames.length-1,torso(source.frames.length-1)])
    points.sort((a,b)=>a[0]-b[0])
    for(const [t,row] of out.entries()){
      const [a,u]=points.findLast(p=>p[0]<=t)
      const [b,v]=points.find(p=>p[0]>t)??[a+1,u]
      let value=u+(v-u)*ramp(t,a,b)
      if(t>a&&b===next.start&&a<next.start){
        const recenter=s===side?planted.start:planted.end
        value=u+(approach-u)*ramp(t,a,Math.max(a+1,recenter))
          +release*ramp(t,Math.max(a,change),b)
      }
      row[s]=value
    }
  }
  if(open||plantMM!==undefined){
    const key=planted.side
    const mark=source.frames[planted.start].actors.find(a=>a.id===plan.id)
    const sample=projectFloor(source)
    const heel=source.systems.actors.tracks[plan.id].rig.heel
    const foot=mark.joints[key+'Foot'],hit=sample(foot)
    check(hit.valid&&hit.body===source.metadata.grade.bedId,'无法识别承重处地形')
    const clearance=foot[1]-hit.point[1]-heel/hit.normal[1]
    const vertical=plantMM===undefined?0:Math.min(0,plantMM/1000-clearance)
    const prev=supports.findLast(w=>w.side===key&&w.end<planted.start)
    for(const [t,row] of out.entries()){
      row[key]+=open*ramp(t,prev?.end??0,planted.start)*(1-ramp(t,planted.end,follow.start))
      const width=source.fps*.12
      const blend=ramp(t,planted.start-width,planted.start)*(1-ramp(t,planted.end,planted.end+width))
      if(blend)row.plant={[key]:vertical*blend}
    }
  }
  return out
}

function kneel(a,k,b,h,f,e){
  const u=dist(k,a),v=dist(b,k),d=dist(f,h),n=unit(sub(f,h))
  check(d>Math.abs(u-v)&&d<u+v+1e-7,'腿长不允许该步幅')
  const length=(u*u-v*v+d*d)/(2*d)
  const r=Math.sqrt(Math.max(0,u*u-length*length))
  const old=along(sub(k,a),unit(sub(b,a)))
  const front=unit(along(flat(sub(e,f)),n))
  const blend=ease(len(old)/.045)
  const direction=unit(add(mul(unit(along(old,n),front),blend),mul(front,1-blend)),front)
  return add(add(h,mul(n,length)),mul(direction,r))
}

function pose(source,plan,delta,lifts){
  const target=structuredClone(source)
  const sample=projectFloor(source)
  const {id,axis}=plan
  const {heel,toe}=source.systems.actors.tracks[id].rig
  const floor=(p,r)=>{
    const h=sample(p)
    check(h.valid&&h.body===source.metadata.grade.bedId&&h.unit==='m'&&h.normal[1]>.75,'超出有效缓坡')
    return h.point[1]+r/h.normal[1]
  }
  const rows=target.frames.map((frame,t)=>{
    const actor=frame.actors.find(a=>a.id===id)
    const d=delta[t],j=actor.joints
    const offset=mul(axis,d.torso)
    const legs={}
    const active=d.torso||d.Left||d.Right||d.plant||lifts[t]?.Left||lifts[t]?.Right
    if(!active)return {active,ceiling:0,ideal:0}
    let ceiling=Infinity
    for(const s of sides){
      const [hip,k,a,b]=['Thigh','Shin','Foot','Toes'].map(name=>j[s+name])
      const h=add(hip,offset)
      const f=add(a,mul(axis,d[s]))
      let e=add(b,mul(axis,d[s]))
      const length=dist(a,b)
      if(d[s]){
        f[1]+=floor(f,heel)-floor(a,heel)
        const original=b[1]-floor(b,toe)
        const axisFoot=unit(flat(sub(b,a)))
        for(let n=0;n<10;n++){
          const y=floor(e,toe)+original-f[1]
          check(Math.abs(y)<length,'趾端高差超出足长')
          e=lift(add(f,mul(axisFoot,Math.sqrt(length**2-y**2))),y)
        }
      }
      const extra=(lifts[t]?.[s]??0)/1000+(d.plant?.[s]??0)
      f[1]+=extra;e[1]+=extra
      const reach=(dist(hip,k)+dist(k,a))**2-len(flat(sub(f,h)))**2
      check(reach>0,'骨盆与落脚距离过大')
      ceiling=Math.min(ceiling,f[1]+Math.sqrt(reach)-h[1]-.004*ease(Math.abs(d.torso)/.05))
      legs[s]={hip,k,a,f,e}
    }
    return {active,actor,legs,offset,ceiling,ideal:(legs.Left.f[1]-legs.Left.a[1]+legs.Right.f[1]-legs.Right.a[1]
      -(d.plant?.Left??0)-(d.plant?.Right??0))/2}
  })
  const heights=rows.map(r=>Math.min(r.ceiling,r.ideal))
  for(let n=0;n<18;n++)for(let i=0;i<rows.length;i++){
    const r=rows[i]
    if(r.active)heights[i]=Math.min(r.ceiling,(r.ideal+(heights[i-1]??0)+(heights[i+1]??0))/3)
  }
  for(const [t,{actor,active,legs,offset}] of rows.entries()){
    if(!active)continue
    const move=lift(offset,heights[t])
    const j=Object.fromEntries(Object.entries(actor.joints).map(([k,p])=>[k,add(p,move)]))
    for(const s of sides){
      const {hip,k,a,f,e}=legs[s]
      j[s+'Foot']=f
      j[s+'Toes']=e
      j[s+'Shin']=kneel(hip,k,a,j[s+'Thigh'],f,e)
    }
    actor.rotations=rotatedLegs(actor,j)
    actor.joints=j
  }
  return target
}

export function walk(source,plan,options){
  const timeline=transfers(source,plan,options)
  const passes=[]
  let lifts=[]
  for(let i=0;i<8;i++){
    const project=pose(source,plan,timeline,lifts)
    const {heights,...state}=floorLoop(project,{margin:.045})
    passes.push(state)
    if(state.worst>=0){
      project.metadata.deflect={plan,options,timeline,lifts,passes}
      return project
    }
    lifts=heights.map((h,t)=>Object.fromEntries(sides.map(s=>[s,h[s]+(lifts[t]?.[s]??0)])))
    check(lifts.every(v=>Math.max(v.Left,v.Right)<8),'落脚修正量过大')
  }
  throw Error('重排后鞋底仍有穿地风险')
}
