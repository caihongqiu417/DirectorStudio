import {adjustWalk} from '../edit.mjs'
import {rotatedLegs} from '../legs.mjs'
import {projectFloor} from '../recheck/fit/case.mjs'
import {add,sub,flat,len,mix,dot,dist,unit,mul,ease,rotate,axisAngle,clamp} from '../../../actors/math.mjs'

const sides=['Left','Right']
const shift=(p,y)=>add(p,[0,y,0])
const project=(v,n)=>sub(v,mul(n,dot(v,n)))
const rad=Math.PI/180

// At stance, evaluate both spheres against the actual oriented floor.
function walker(take){
  const sample=projectFloor(take)
  const {bedId,fit}=take.metadata.grade
  const {heel,toe}=take.systems.actors.tracks[take.metadata.grade.id].rig
  const [x0,z0,x1,z1]=fit.bounds
  const height=(p,r=0)=>{
    const [x,,z]=p,h=sample(p)
    if(!h.valid||h.unit!=='m'||h.normal[1]<.75||h.body!==bedId||
      Math.min(x-x0,x1-x,z-z0,z1-z)<r)throw Error('落脚点超出原始有效坡面')
    return h.point[1]+r/h.normal[1]
  }
  return (j,s,delta,pad)=>{
    const a=j[s+'Foot'],b=j[s+'Toes']
    const foot=add(a,delta)
    foot[1]=height(foot,heel)+Math.max(0,a[1]-height(a)-heel)+pad
    const lift=Math.max(0,b[1]-height(b)-toe)
    const L=dist(a,b),heading=unit(flat(sub(b,a)))
    let end=add(b,delta)
    const free=ease(Math.max(lift,foot[1]-height(foot,heel)-pad)/(.55*L))
    for(let i=0;i<16;i++){
      const y=(height(end,toe)+lift+pad-foot[1])*(1-free)+(b[1]-a[1])*free
      if(Math.abs(y)>=L)throw Error('脚掌超出原骨长')
      const next=shift(add(foot,mul(heading,Math.sqrt(L*L-y*y))),y)
      if(dist(next,end)<1e-8||i===15){
        const up=Math.max(0,height(next,toe)+pad-next[1])
        return {foot:shift(foot,up),toe:shift(next,up)}
      }
      end=next
    }
    throw Error('脚掌未收敛')
  }
}

function joint(leg,rise,spin,bias){
  const {hip,knee,ankle,foot,toe,u,l}=leg
  const start=shift(hip,rise)
  const direction=unit(sub(foot,start)),d=dist(start,foot)
  if(d<Math.abs(u-l)||d>u+l+1e-6)throw Error('髋膝距离超出腿长')
  const x=(u*u-l*l+d*d)/(2*d),radius=Math.sqrt(Math.max(0,u*u-x*x))
  const center=add(start,mul(direction,x))
  const old=project(sub(knee,hip),unit(sub(ankle,hip)))
  const front=unit(project(flat(sub(toe,foot)),direction))
  const bent=unit(project(old,direction),front)
  const pole=unit(mix(front,bent,ease(len(old)/.035)),front)
  const target=add(rotate(axisAngle(direction,spin*rad),mul(pole,radius)),project(bias,direction))
  return add(center,mul(unit(target,pole),radius))
}

export function stride(source,plan,options={},feedback=[],lifts=[]){
  const {id,side,tick,towards,sign}=plan
  const {move=0,stance=0,reach=0,when=.1,seconds=.24,turn=0,lead=0,
    width=.25,crouch=0,pad=.5,spread=0,other=0,glide=0}=options
  if(![move,stance,reach,when,seconds,turn,lead,width,crouch,pad,spread,other,glide].every(Number.isFinite)
    ||seconds<=0||width<=0||pad<0||Math.abs(turn)>55)throw Error('步态参数无效')
  const shiftBy=mul(towards,move*.001)
  const take=move?adjustWalk(source,{id,value:shiftBy}):structuredClone(source)
  const walk=walker(take),{fps}=take
  const {supports}=take.metadata.grade
  const pelvis=f=>f.actors.find(a=>a.id===id).joints.Pelvis
  const heading=unit(flat(sub(pelvis(take.frames.at(-1)),pelvis(take.frames[0]))))
  const push=tick+Math.round(when*fps)
  const before=supports.findLast(w=>w.side===side&&w.end<push)?.end??0
  const after=supports.find(w=>w.side===side&&w.start>push)?.start??take.frames.length-1
  if(supports.some(w=>w.side===side&&w.start<=push&&w.end>=push)&&reach)
    throw Error('试探点在承重窗内')
  const rows=take.frames.map((f,i)=>{
    const actor=f.actors.find(a=>a.id===id),j=actor.joints
    const legs={}
    const swing=ease(1-Math.abs(i-push)/Math.min(seconds*fps,i<push?push-before:after-push))
    const bend=.5+.5*Math.cos(Math.PI*clamp(Math.abs((i-tick)/fps-lead)/width))
    let ceiling=0
    for(const s of sides){
      const dir=s===side?1:-1
      const adjust=s===side?feedback[i]:null
      const slope=s===side?(push-i)/fps*swing*glide:0
      const delta=add(add(mul(towards,.001*(dir*stance+(s===side?reach*swing:-other))),
        adjust?.foot??[0,0,0]),mul(heading,slope))
      const {foot,toe}=walk(j,s,delta,(pad+(lifts[i]?.[s]??0))*.001)
      const [hip,knee,ankle]=['Thigh','Shin','Foot'].map(k=>j[s+k])
      const u=dist(hip,knee),l=dist(knee,ankle)
      const h2=(u+l)**2-len(flat(sub(foot,hip)))**2
      if(h2<=0)throw Error('走位超出腿长')
      ceiling=Math.min(ceiling,foot[1]+Math.sqrt(h2)-hip[1])
      const spin=dir===1?sign*turn*bend:0
      const bias=add(mul(towards,.001*spread*dir),adjust?.knee??[0,0,0])
      legs[s]={foot,toe,hip,knee,ankle,u,l,spin,bias}
    }
    return {actor,legs,ceiling,bend}
  })
  const rises=rows.map(r=>Math.min(r.ceiling,-.001*crouch*r.bend))
  for(let t=0;t<30;t++)for(let i=0;i<rows.length;i++){
    const {ceiling,bend}=rows[i]
    rises[i]=Math.min(ceiling,(-.001*crouch*bend+3*((rises[i-1]??0)+(rises[i+1]??0)))/7)
  }
  for(const [i,{actor,legs}] of rows.entries()){
    const j=Object.fromEntries(Object.entries(actor.joints).map(([k,p])=>[k,shift(p,rises[i])]))
    for(const s of sides){
      const leg=legs[s]
      j[s+'Foot']=leg.foot
      j[s+'Toes']=leg.toe
      j[s+'Shin']=joint(leg,rises[i],leg.spin,leg.bias)
    }
    actor.rotations=rotatedLegs(actor,j)
    actor.joints=j
  }
  delete take.metadata.walkChoices
  take.metadata.recouple={plan,options}
  if(feedback.length)take.metadata.recouple.feedback=structuredClone(feedback)
  if(lifts.length)take.metadata.recouple.lifts=structuredClone(lifts)
  return take
}
