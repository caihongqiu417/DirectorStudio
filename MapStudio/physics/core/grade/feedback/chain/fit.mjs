import {add,sub,mul,unit,dist,axisAngle,rotate,dot,clamp,len,mix,flat} from '../../../../actors/math.mjs'
import {segmentGap as gap} from '../../recheck/fit/gap.mjs'
import {plant} from './plant.mjs'

export const sides=['Left','Right']
const zero=[0,0,0]
const project=(v,n)=>sub(v,mul(n,dot(v,n)))
const sq=x=>x*x
const deg=Math.PI/180
const clip=(v,m)=>len(v)>m?mul(unit(v),m):v

// Average only the loaded segments. Project the response into the local
// lateral direction to avoid advancing or braking the authored walk.
function lean(f,{weight,limit}){
  const axis=unit(flat(sub(f.legs.Left.hip,f.legs.Right.hip)))
  let drive=0
  for(const p of Object.values(f.legs)){
    if(!p.touch&&!(p.impulse>0))continue
    const bias=mix(sub(p.actualKnee,p.knee),sub(p.actualAnkle,p.ankle),.35)
    if(Math.abs(dot(bias,axis))>Math.abs(drive))drive=dot(bias,axis)
  }
  return clip(mul(axis,weight*drive),limit)
}

function smooth(values,radius){
  return values.map((v,i)=>{
    let sum=zero
    for(let j=-radius;j<=radius;j++)sum=add(sum,mul(values[i+j]??zero,radius+1-Math.abs(j)))
    return mul(sum,1/sq(radius+1))
  })
}

function hips(frames,feet,opts,centers){
  const shift=smooth(frames.map((f,i)=>add(lean(f,opts),centers?.[i]??zero)),opts.window)
  const ys=frames.map((f,i)=>Math.min(...sides.map(s=>{
    const {hip,knee,ankle}=f.legs[s],to=feet[i][s].foot
    const chord=sub(to,add(hip,shift[i]))
    const max=sq(dist(hip,knee)+dist(knee,ankle))-sq(len(flat(chord)))
    if(max<0)throw Error('换步已超出腿长')
    return chord[1]+Math.sqrt(max)
  })))
  const y=shift.map((p,i)=>Math.min(ys[i],-len(p)*opts.drop))
  // Only lower the pelvis as needed. Smooth neighbouring samples without
  // ever crossing the ceiling set by either fixed foot.
  for(let t=0;t<14;t++)for(let i=0;i<y.length;i++){
    if(!len(shift[i])&&ys[i]>=-1e-8)continue
    y[i]=Math.min(ys[i],(-len(shift[i])*opts.drop+3*((y[i-1]??0)+(y[i+1]??0)))/7)
  }
  return shift.map((v,i)=>add(v,[0,Math.abs(y[i])>1e-8?y[i]:0,0]))
}

export function legBox(hip,knee,ankle,box){
  const top=gap(mix(hip,knee,.36),knee,.075,.055,box)
  const low=gap(knee,ankle,.054,.042,box)
  return {top,low}
}

function candidates(f,side,offset,foot,o,partner,padded){
  const {hip,knee,ankle,actualKnee,actualAnkle,touch,impulse}=f.legs[side]
  const start=add(hip,offset),a=dist(hip,knee),b=dist(knee,ankle)
  const axis=unit(sub(foot,start)),d=dist(start,foot)
  if(d<1e-6||d>a+b+1e-7||d<Math.abs(a-b))throw Error('腿长不允许当前脚印')
  const x=(a*a-b*b+d*d)/(2*d),r=Math.sqrt(Math.max(0,a*a-x*x))
  const center=add(start,mul(axis,x))
  const old=project(sub(knee,hip),unit(sub(ankle,hip)))
  const forward=unit(project(flat(sub(f.joints[side+'Toes'],ankle)),axis))
  const pole=unit(project(len(old)<o.straight?forward:old,axis),forward)
  const loaded=touch||impulse>0
  const active=loaded||padded||len(offset)>1e-7||dist(foot,ankle)>1e-7
  const span=active?Math.floor(o.angle/o.increment):0
  const choices=[]
  for(let t=-span;t<=span;t++){
    const turn=t*o.increment
    const p=active?add(center,mul(rotate(axisAngle(axis,turn*deg),pole),r)):knee
    const delta=sub(p,knee)
    const {top,low}=legBox(start,p,foot,f.box)
    const overlap=Math.max(0,o.margin-low,o.margin-top)
    const miss=touch?Math.max(0,Math.min(top,low)-o.margin):0
    const proxy=sq(dist(p,actualKnee))+.15*sq(dist(sub(p,foot),sub(actualKnee,actualAnkle)))
    const motion=mix(offset,sub(foot,ankle),.5)
    const follow=sq(dist(delta,motion))
    let separation=0
    if(partner){
      const other=f.legs[side==='Left'?'Right':'Left']
      for(const x of [-.6,-.25,0,.25,.5,.75]){
        const get=(h,k,a)=>x<0?mix(k,h,-x):mix(k,a,x)
        const old=get(hip,knee,ankle),oldOther=get(other.hip,other.knee,other.ankle)
        const now=get(start,p,foot),next=get(add(other.hip,offset),partner.knee,partner.foot)
        const target=Math.min(dist(old,oldOther),x<0?.145:.11)
        separation+=sq(Math.max(0,target-dist(now,next)))
      }
    }
    const cost=o.contact*sq(overlap)+o.releaseCost*sq(miss)+proxy+.16*dot(delta,delta)+.002*sq(turn*deg)
      +o.follow*follow+o.separation*separation
    choices.push({point:p,cost,delta,turn})
  }
  return choices
}

function solve(frames,side,offsets,feet,opt,partner){
  let prior=[]
  for(const [i,f] of frames.entries()){
    const opposite=side==='Left'?'Right':'Left'
    const padded=opt.padding&&frames.slice(Math.max(0,i-opt.padding),i+opt.padding+1)
      .some(row=>row.legs[side].touch||row.legs[side].impulse>0)
    const choices=candidates(f,side,offsets[i],feet[i][side].foot,opt,partner&&{knee:partner[i].point,foot:feet[i][opposite].foot},padded)
    for(const candidate of choices){
      let best=Infinity
      for(const n of prior){
        const score=n.total+opt.smooth*sq(dist(candidate.delta,n.delta))
        if(score<best){best=score;candidate.prev=n}
      }
      candidate.total=candidate.cost+(prior.length?best:0)
    }
    prior=choices
  }
  const track=[]
  for(let n=prior.reduce((a,b)=>a.total<b.total?a:b);n;n=n.prev)track.push({point:n.point,turn:n.turn})
  return track.reverse()
}

export function fitRig(raw,opts={},take){
  const settings={weight:.9,limit:.12,drop:.20,window:5,angle:75,increment:3,contact:25,margin:.004,smooth:12,
    lateral:1.25,delay:.47,second:1,approach:6,release:9,secondIn:7,lead:11,retreat:4,hip:.78,hipDepth:.12,
    follow:0,separation:0,releaseCost:3,lag:0,advance:0,swingDepth:0,padding:0,straight:1e-5,...opts}
  if(!Object.values(settings).every(v=>Number.isFinite(v)&&v>=0)||settings.increment<1||
    settings.angle>135||settings.window>60||!Number.isInteger(settings.window)||
    !Number.isInteger(settings.padding)||!raw?.frames?.length)throw Error('动作或调骨参数无效')
  const plan=take&&plant(raw,take,settings)
  const feet=plan?.feet??raw.frames.map(f=>Object.fromEntries(sides.map(s=>[s,{foot:f.legs[s].ankle,toe:f.joints[s+'Toes']}])))
  const offsets=hips(raw.frames,feet,settings,plan?.centers)
  const tracks=Object.fromEntries(sides.map(s=>[s,solve(raw.frames,s,offsets,feet,settings)]))
  if(settings.separation)for(const s of sides){
    tracks[s]=solve(raw.frames,s,offsets,feet,settings,tracks[s==='Left'?'Right':'Left'])
  }
  const result=structuredClone(raw)
  result.settings=settings
  if(plan)result.step=plan.step
  for(const [i,f] of result.frames.entries()){
    const j=f.joints
    for(const name of Object.keys(j))j[name]=add(j[name],offsets[i])
    f.poles={}
    for(const s of sides){
      j[s+'Shin']=tracks[s][i].point.slice()
      f.poles[s]=tracks[s][i].turn
      j[s+'Foot']=feet[i][s].foot.slice()
      j[s+'Toes']=feet[i][s].toe.slice()
    }
  }
  return result
}
