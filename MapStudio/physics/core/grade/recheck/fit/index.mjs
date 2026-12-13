// Visual-only pose proposal. The rigid and environmental state remains authoritative.
import {add,sub,mul,dot,len,dist,unit,flat,clamp} from '../../../../actors/math.mjs'
import {rotatedLegs} from '../../legs.mjs'
import {sphereBoxGap} from '../index.mjs'
import {segmentGap} from './gap.mjs'

const sides=['Left','Right']
const check=(ok,s)=>{if(!ok)throw Error(s)}
const angle=(a,b)=>Math.acos(clamp(dot(unit(a),unit(b)),-1,1))
const reject=(u,n)=>sub(u,mul(n,dot(u,n)))
const zero=[0,0,0]
const square=p=>dot(p,p)
const degrees=Math.PI/180

function ground(sample,p){
  const hit=sample(p)
  check(hit.valid&&hit.unit==='m'&&hit.normal[1]>.75&&Number.isFinite(hit.point[1]),'脚下缺少可靠缓坡')
  return hit.point[1]
}

// Solve on the two-bone reach circle. Preserve the original bend
// plane unless a straight leg has no preferred pole.
export function knee(a,b,c,next,heading){
  const l=dist(a,b),r=dist(b,c),d=dist(a,next)
  if(d>l+r+1e-10||d<Math.abs(l-r)-1e-10||d<1e-8)return null
  const axis=unit(sub(next,a)),x=(l*l-r*r+d*d)/(2*d)
  const radius=Math.sqrt(Math.max(0,l*l-x*x))
  const hint=reject(heading,axis)
  const bend=reject(reject(sub(b,a),unit(sub(c,a))),axis)
  if(len(bend)<1e-6&&len(hint)<1e-6)return null
  const pole=len(bend)<1e-6?unit(hint):unit(bend)
  return add(add(a,mul(axis,x)),mul(pole,radius))
}

function plan(actor,box,side,rig,sample,continuous,shin){
  const j=actor.joints
  const [a,b,c,d]=['Thigh','Shin','Foot','Toes'].map(k=>j[side+k])
  check([a,b,c,d].every(v=>v?.length===3&&v.every(Number.isFinite)),'需要连续的腿、脚跟和脚尖骨点')
  const heading=flat(sub(d,c))
  check(len(heading)>1e-5,'脚掌接近竖直，请保留原动作')
  const gap=(u,v)=>continuous?segmentGap(u,v,rig.heel,rig.toe,box):
    Math.min(sphereBoxGap(u,rig.heel,box),sphereBoxGap(v,rig.toe,box))
  const shinGap=(u,v)=>shin?segmentGap(u,v,shin,shin,box):Infinity
  return {a,b,c,d,gap,shinGap,oldShin:shinGap(b,c),oldGap:gap(c,d),heelY:c[1]-ground(sample,c),toeY:d[1]-ground(sample,d),
    length:dist(c,d),heading:unit(heading),ankle:angle(sub(c,b),sub(d,c))}
}

// Solve both terrain heights independently. Intersect the fixed foot
// length with the toe's terrain profile, retaining the original heading.
function newSole(p,delta,sample,yaw){
  if(!delta[0]&&!delta[2]&&!yaw)return {heel:p.c,toe:p.d}
  const [x,,z]=p.heading,cs=Math.cos(yaw),sn=Math.sin(yaw)
  const heading=[x*cs+z*sn,0,z*cs-x*sn]
  const heel=delta[0]||delta[2]?add(p.c,delta):p.c
  if(heel!==p.c)heel[1]=ground(sample,heel)+p.heelY
  let toe=add(p.d,delta)
  for(let k=0;k<8;k++){
    const y=ground(sample,toe)+p.toeY
    const x2=p.length**2-(y-heel[1])**2
    if(x2<1e-10)return null
    const end=add(heel,mul(heading,Math.sqrt(x2)))
    end[1]=y
    if(dist(end,toe)<1e-8)return {heel,toe:end}
    toe=end
  }
  return null
}

function candidate(p,sole,maxAngle,clearance){
  if(!sole)return null
  const {heel,toe}=sole
  if(p.gap(heel,toe)<clearance)return null
  const bend=heel===p.c?p.b:knee(p.a,p.b,p.c,heel,p.heading)
  if(!bend)return null
  if(p.shinGap(bend,heel)<Math.min(0,p.oldShin)-1e-7)return null
  const ankle=angle(sub(heel,bend),sub(toe,heel))-p.ankle
  if(Math.abs(ankle)>maxAngle)return null
  const dc=sub(heel,p.c),dd=sub(toe,p.d),db=sub(bend,p.b)
  return {heel,toe,bend,dc,dd,db,ankle,cost:square(dc)+square(dd)+.2*square(db)}
}

function temporal(u,v,step){
  if(!u||!v)return 0
  const c=square(sub(v.dc,u.dc)),d=square(sub(v.dd,u.dd)),b=square(sub(v.db,u.db))
  if(c>step**2+1e-12||d>step**2+1e-12||b>(1.5*step)**2+1e-12||
    Math.abs(v.ankle-u.ankle)>1.75*degrees)return Infinity
  return 4*(c+d)+2*b
}

function groupFrames(plans,supports,side,ramp,clearance){
  const groups=[]
  const stance=supports.filter(s=>s.side===side)
  for(let i=0;i<plans.length;){
    const held=stance.find(s=>s.start===i)
    const last=held?.end??i
    check(last>=i&&last<plans.length,'支撑帧越界')
    const active=plans.slice(i,last+1).some(p=>p.oldGap<clearance)
    groups.push({first:i,last,active,held:!!held})
    i=last+1
  }
  // Do not move a neighbouring planted foot just to make space for a ramp.
  for(let i=0;i<groups.length;i++){
    if(!groups[i].active)continue
    groups[i].weight=1
    for(const dir of [-1,1])for(let k=1;k<=ramp;k++){
      const g=groups[i+dir*k]
      if(!g||g.held)break
      const t=1-k/(ramp+1)
      g.weight=Math.max(g.weight??0,t*t*(3-2*t))
    }
  }
  return groups
}

// A fully extended leg is a boundary of the feasible region. A uniform
// position grid alone misses it, especially with a planted foot on a slope.
function reachEdge(block,delta,r,sample){
  const p=block[0],at=u=>{
    const h=add(p.c,u)
    h[1]=ground(sample,h)+p.heelY
    return h
  }
  const slack=(f,h)=>dist(f.a,f.b)+dist(f.b,f.c)-dist(f.a,h)
  const h=at(delta)
  const tight=block.reduce((a,b)=>slack(a,h)<slack(b,h)?a:b)
  if(Math.abs(slack(tight,h))>r)return null
  const dir=unit(flat(sub(h,tight.a)),zero)
  const shift=t=>add(delta,mul(dir,t))
  const reachable=t=>{
    const end=at(shift(t))
    return block.every(f=>slack(f,end)>=0)
  }
  let lo=-r,hi=r
  if(!reachable(lo)||reachable(hi))return null
  for(let i=0;i<32;i++){
    const mid=(lo+hi)/2
    if(reachable(mid))lo=mid
    else hi=mid
  }
  return shift(lo)
}

function solve(plans,groups,{sample,resolution,maxShift,maxAngle,step,clearance,yaw}){
  const grid=[],near=[],limit=Math.floor(maxShift/resolution),reach=Math.min(2*limit,Math.ceil(step/resolution)+2)
  const row=2*(limit+reach)+1
  for(let x=-limit;x<=limit;x++)for(let z=-limit;z<=limit;z++){
    if(Math.hypot(x,z)*resolution<=maxShift+1e-12)grid.push({key:x*row+z,delta:[x*resolution,0,z*resolution]})
  }
  for(let x=-reach;x<=reach;x++)for(let z=-reach;z<=reach;z++)
    if(Math.hypot(x,z)*resolution<=step+2*resolution)near.push(x*row+z)
  let frontier=null
  for(const g of groups){
    const block=plans.slice(g.first,g.last+1),next=new Map()
    const staticSole=g.held&&block.every(p=>dist(p.c,block[0].c)<1e-9&&dist(p.d,block[0].d)<1e-9)
    const options=g.weight?grid.slice():[{key:0,delta:zero}]
    if(g.weight&&staticSole)for(const cell of grid){
      const delta=reachEdge(block,cell.delta,resolution,sample)
      if(delta&&len(delta)<=maxShift)options.push({key:cell.key,delta})
    }
    for(const {key,delta} of options){
      let cost=0
      const frames=[]
      for(const p of block){
        const sole=staticSole&&frames.length&&len(delta)>0?frames[0]:newSole(p,delta,sample,(g.weight??0)*yaw)
        const node=candidate(p,sole,maxAngle,clearance)
        if(!node||len(node.dd)>maxShift)break
        cost+=node.cost+temporal(frames.at(-1),node,step)
        if(!Number.isFinite(cost))break
        frames.push(node)
      }
      if(frames.length!==block.length)continue
      let min=frontier?Infinity:0,parent=null
      if(frontier)for(const offset of near){
        const prev=frontier.get(key+offset)
        if(!prev||prev.cost>=min)continue
        const total=prev.cost+temporal(prev.frames.at(-1),frames[0],step)
        if(total<min){parent=prev;min=total}
      }
      if(cost+min<(next.get(key)?.cost??Infinity))next.set(key,{cost:cost+min,parent,frames})
    }
    check(next.size,'第 '+g.first+' 至 '+g.last+' 帧无连续可达姿势，保留原动作')
    frontier=next
  }
  let best=[...frontier.values()].reduce((a,b)=>a.cost<=b.cost?a:b)
  const output=[]
  for(let it=best;it;it=it.parent)output.unshift(...it.frames)
  return output
}

export function visualFit({actors,boxes,sample,rig,supports,fps,resolution=.002,maxShift=.05,
  maxAnkleDegrees=5,correctionSpeed=.192,clearance=.0003,rampSeconds=.25,continuous=true,shin,yawDegrees=0}){
  check(actors?.length&&actors.length===boxes?.length&&actors.every(a=>a.id===actors[0].id),
    '需同一演员与逐帧世界碰撞盒')
  check(typeof sample==='function'&&Array.isArray(supports)&&
    [rig?.heel,rig?.toe,fps,resolution,maxShift,maxAnkleDegrees,correctionSpeed,rampSeconds].every(x=>x>0&&Number.isFinite(x))&&
    Number.isFinite(clearance)&&clearance>=0&&maxShift/resolution<=50&&Number.isFinite(yawDegrees)&&
    Math.abs(yawDegrees)<=10&&(shin===undefined||Number.isFinite(shin)&&shin>0),'检查采样、半径、帧率和搜索参数')
  for(const s of supports)check(sides.includes(s.side)&&Number.isSafeInteger(s.start)&&Number.isSafeInteger(s.end)&&
    s.start>=0&&s.start<=s.end&&s.end<actors.length,'支撑帧越界')
  const output=structuredClone(actors)
  for(const side of sides){
    const plans=actors.map((a,i)=>plan(a,boxes[i],side,rig,sample,continuous,shin))
    if(plans.every(p=>p.oldGap>=clearance))continue
    const groups=groupFrames(plans,supports,side,Math.ceil(fps*rampSeconds),clearance)
    const nodes=solve(plans,groups,{sample,resolution,maxShift,maxAngle:maxAnkleDegrees*degrees,
      step:correctionSpeed/fps,clearance,yaw:yawDegrees*degrees})
    for(const [t,n] of nodes.entries()){
      if(!n.cost)continue
      const j=output[t].joints
      j[side+'Shin']=n.bend
      j[side+'Foot']=n.heel
      j[side+'Toes']=n.toe
    }
  }
  for(const [i,a] of actors.entries())if(a.rotations)for(const side of sides){
    if(['Foot','Toes'].every(k=>dist(a.joints[side+k],output[i].joints[side+k])<1e-10))continue
    const rotations=rotatedLegs(a,output[i].joints)
    for(const key of ['Thigh','Shin','Foot'])if(rotations[side+key])output[i].rotations[side+key]=rotations[side+key]
  }
  return output
}

// The overlay deliberately has no simulation systems, timeline or editable
// actor input. Only the renderer consumes it after obtaining a solved frame.
export function poseLayer(sourceDigest,actors,fitted){
  check(sourceDigest&&actors.length&&actors.length===fitted.length,'缺少原工程标识或骨架帧')
  const id=actors[0].id
  const frames=actors.map((a,i)=>{
    const b=fitted[i],joints={},rotations={}
    check(a.id===id&&b.id===id,'预览演员不一致')
    for(const side of sides)for(const suffix of ['Thigh','Shin','Foot','Toes']){
      const key=side+suffix
      if(dist(a.joints[key],b.joints[key])>0)joints[key]=b.joints[key]
      if(b.rotations?.[key]&&JSON.stringify(b.rotations[key])!==JSON.stringify(a.rotations[key]))
        rotations[key]=b.rotations[key]
    }
    return Object.keys(joints).length||Object.keys(rotations).length?{joints,rotations}:null
  })
  return structuredClone({visualOnly:true,sourceDigest,id,frames})
}

export function displayFrame(frame,layer,sourceDigest){
  if(!layer)return frame
  check(layer.visualOnly&&layer.sourceDigest===sourceDigest&&frame.actors.some(a=>a.id===layer.id),
    '镜头或演员已改变，请重新求解')
  const patch=layer.frames[frame.tick]
  check(patch!==undefined,'当前帧不在预览内')
  if(!patch)return frame
  const {joints,rotations}=structuredClone(patch)
  return {...frame,actors:frame.actors.map(a=>a.id!==layer.id?a:{
    ...a,joints:{...a.joints,...joints},...(a.rotations&&{rotations:{...a.rotations,...rotations}})
  })}
}
