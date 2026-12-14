import {Quaternion,Vector3} from 'three'
import {add,sub,unit,dist,mix,dot,mul,clamp} from '../../../actors/math.mjs'
import {floorLoop} from '../recouple/substep.mjs'

const check=(v,s)=>{if(!v)throw Error(s)}
const sides=['Left','Right']
const links=[['Pelvis','Spine'],['Spine','Chest'],['Chest','Neck'],['Neck','Head'],
  ...sides.flatMap(s=>[['Pelvis',s+'Thigh'],['Chest',s+'UpperArm'],[s+'UpperArm',s+'Forearm'],[s+'Forearm',s+'Hand']])]

// A positive, piecewise smooth source-time rate. The after-contact ramp
// returns all lost phase by the original last frame, with no hold or loop.
export function clock(length,start,{rate=.22,duration=15,anticipate=0,ramp=2,recover=7,
  secondRate=rate,after=0,crossfade=2,extend=false,finishRate=secondRate,finishAfter=duration}={}){
  check(rate>0&&rate<1&&duration>=1&&ramp>=0&&recover>=1&&Number.isInteger(length)&&
    secondRate>0&&secondRate<1&&finishRate>0&&finishRate<1&&crossfade>0&&
    [start,rate,duration,anticipate,ramp,recover,after,crossfade,secondRate,finishRate,finishAfter].every(Number.isFinite),'动作速率参数无效')
  const last=length-1,begin=start-anticipate,end=begin+duration
  check(begin-ramp>=0&&end+ramp<last,'没有足够的起势或收势')
  const weight=t=>t<begin?(ramp?clamp((t-(begin-ramp))/ramp):0):
    t<end?1:(ramp?clamp(1-(t-end)/ramp):0)
  const sample=(i,n)=>{
    const t=i+.5
    const speed=rate+clamp((t-begin-after)/crossfade)*(secondRate-rate)
      +clamp((t-begin-finishAfter)/crossfade)*(finishRate-secondRate)
    const brake=weight(t)*(1-speed)
    const regain=clamp((t-end-ramp)/recover)*clamp((n-t)/recover)
    return {brake,regain}
  }
  const lost=Array.from({length:last},(_,i)=>sample(i,last)).reduce((s,r)=>s+r.brake,0)
  const extra=extend?Math.round(lost):0
  const rows=Array.from({length:last+extra},(_,i)=>sample(i,last+extra))
  const debt=lost-extra
  const allowance=rows.reduce((s,r)=>s+r.regain,0)
  check(allowance>0&&1+debt/allowance<=1.95,'收势过短，剩余动作会被挤得太快')
  const result=[0]
  for(const row of rows)result.push(result.at(-1)+1-row.brake+debt*row.regain/allowance)
  result[last+extra]=last
  return result
}

function knee(hip,a,b,target,guide){
  const d=dist(hip,target)
  check(d>Math.abs(a-b)&&d<=a+b+1e-7,'腿长不允许此落脚点')
  const n=unit(sub(target,hip)),x=(a*a-b*b+d*d)/(2*d)
  const q=add(hip,mul(n,x)),g=sub(guide,q)
  const r=Math.sqrt(Math.max(0,a*a-x*x))
  const pole=unit(sub(g,mul(n,dot(n,g))),unit([0,-n[2],n[1]]))
  return add(q,mul(pole,r))
}

function key(actor,b,w,lift){
  const a=actor.joints
  const j=Object.fromEntries(Object.keys(a).map(k=>[k,mix(a[k],b.joints[k],w)]))
  const orig={...j}
  const stick=(u,v)=>{j[v]=add(j[u],mul(unit(sub(orig[v],orig[u])),dist(a[v],a[u])))}
  for(const [u,v] of links)stick(u,v)
  for(const s of sides){
    const h=s+'Thigh',k=s+'Shin',f=s+'Foot',t=s+'Toes'
    const foot=add(orig[f],[0,(lift?.[s]??0)/1000,0])
    j[k]=knee(j[h],dist(a[h],a[k]),dist(a[k],a[f]),foot,orig[k])
    j[f]=foot
    stick(f,t)
  }
  const rotations={}
  for(const [name,q] of Object.entries(actor.rotations)){
    const u=new Quaternion(...q).slerp(new Quaternion(...b.rotations[name]),w)
    if(name.endsWith('Foot')||name.endsWith('Shin')||name.endsWith('Thigh')){
      const child=name.replace(/Foot$|Shin$|Thigh$/,v=>({Foot:'Toes',Shin:'Foot',Thigh:'Shin'})[v])
      const local=new Vector3(...sub(a[child],a[name])).normalize().applyQuaternion(new Quaternion(...q).invert())
      const next=new Vector3(...sub(j[child],j[name])).normalize()
      u.premultiply(new Quaternion().setFromUnitVectors(local.applyQuaternion(u),next))
    }
    rotations[name]=u.normalize().toArray()
  }
  return {...actor,joints:j,rotations}
}

export function remap(take,id,phase,lifts=[]){
  const out=structuredClone(take)
  check(phase.length>=take.frames.length&&phase[0]===0&&phase.at(-1)===take.frames.length-1&&
    phase.every((v,i)=>!i||v>phase[i-1]),'源时间必须连续递增且覆盖整段')
  if(phase.length>take.frames.length){
    check(take.frames.every(f=>f.actors?.length===1&&f.actors[0].id===id&&!f.events?.length&&
      Object.keys(f).every(k=>k==='actors'||k==='events')),'延片需要单人、无外部事件或额外轨道')
    while(out.frames.length<phase.length)out.frames.push(structuredClone(take.frames.at(-1)))
  }
  const actor=i=>take.frames[i].actors.find(a=>a.id===id)
  out.metadata.grade.supports=take.metadata.grade.supports.map(win=>{
    const start=phase.findIndex(p=>p>=win.start-1e-8),end=phase.findLastIndex(p=>p<=win.end+1e-8)
    check(start>=0&&start<=end,'一段支撑被跳过')
    return {...win,start,end}
  })
  for(const [i,t] of phase.entries()){
    if(t===i&&!lifts[i]?.Left&&!lifts[i]?.Right)continue
    const l=Math.floor(t),r=Math.ceil(t)
    const a=actor(l),b=actor(r)
    check(a&&b&&a.rotations,'需要连续世界骨架和关节朝向')
    const f=out.frames[i]
    f.actors=f.actors.map(src=>src.id===id?key(a,b,t-l,lifts[i]):src)
  }
  out.metadata.sustain={id,phase,lifts}
  return out
}

export function grounded(take,id,phase){
  let lifts=[]
  const history=[]
  for(let i=0;i<4;i++){
    const project=remap(take,id,phase,lifts)
    const {heights,...state}=floorLoop(project,{margin:.045})
    history.push(state)
    if(state.worst>=0)return {project,history}
    lifts=heights.map((h,t)=>({Left:h.Left+(lifts[t]?.Left??0),Right:h.Right+(lifts[t]?.Right??0)}))
    check(lifts.every(v=>Math.max(v.Left,v.Right)<10),'校正量过大，换步不可靠')
  }
  throw Error('鞋底仍有穿地风险')
}
