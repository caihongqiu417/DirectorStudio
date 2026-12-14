import {add,sub,mul,unit,dist,dot,clamp,len,mix,flat} from '../../../../actors/math.mjs'
import {segmentGap as gap} from '../../recheck/fit/gap.mjs'
import {projectFloor} from '../../recheck/fit/case.mjs'
import {sides,legBox} from './fit.mjs'

// Segment clearance of the rehearsal capsules. Endpoints, parallel axes,
// and the unconstrained line/line minimum cover the entire closed rectangle.
export function closest(a,b,c,d){
  const u=sub(b,a),v=sub(d,c),w=sub(a,c)
  const A=dot(u,u),B=dot(u,v),C=dot(v,v),D=dot(u,w),E=dot(v,w)
  const det=A*C-B*B
  const at=(s,t)=>dist(mix(a,b,s),mix(c,d,t))
  const t=x=>C>1e-16?clamp(x/C):0,s=x=>A>1e-16?clamp(x/A):0
  let result=Math.min(at(0,t(E)),at(1,t(E+B)),at(s(-D),0),at(s(B-D),1))
  if(det>1e-16){
    const x=(B*E-C*D)/det,y=(A*E-B*D)/det
    if(x>=0&&x<=1&&y>=0&&y<=1)result=Math.min(result,at(x,y))
  }
  return result
}

const parts=(j,s)=>['Thigh','Shin','Foot','Toes'].map(k=>j[s+k])
function legs(j,s){
  const [h,k,a,b]=parts(j,s)
  return [[mix(h,k,.42),k,.063],[k,a,.049],[a,b,.041]]
}
function hands(j,s){
  const [u,v,w]=['UpperArm','Forearm','Hand'].map(k=>j[s+k])
  return [[u,v,.05],[v,w,.041],[w,mix(v,w,1.37),.037]]
}
function between(left,right){
  let min=Infinity
  for(const [a,b,r] of left)for(const [c,d,s] of right)min=Math.min(min,closest(a,b,c,d)-r-s)
  return min
}
const angle=(a,b)=>Math.acos(clamp(dot(unit(a),unit(b)),-1,1))*180/Math.PI
const chains=[['Pelvis','Spine','Chest','Neck','Head'],...sides.flatMap(s=>[
  ['Pelvis',s+'Thigh',s+'Shin',s+'Foot',s+'Toes'],['Chest',s+'UpperArm',s+'Forearm',s+'Hand']])]
const mm=x=>Math.round(1e6*x)/1e3

export function metrics(raw,next,take){
  const sample=projectFloor(take)
  const {heel,toe}=take.systems.actors.tracks[raw.id].rig
  const floor=p=>{
    const h=sample(p)
    if(!h.valid||h.body!==take.metadata.grade.bedId||h.unit!=='m')throw Error('脚底采样无效')
    return h.point[1]
  }
  const peak={},perTick=[],pin={},deltas={}
  let contact=0,box=0,rotation=0,impulse=0,loaded=0,changed=0
  let oldActor=null
  for(const [i,row] of next.frames.entries()){
    const original=raw.frames[i],j=row.joints,o=original.joints,b=original.box
    if(original.tick!==row.tick||JSON.stringify(original.contacts)!==JSON.stringify(row.contacts))
      throw Error('接触轨已变化')
    impulse+=row.contacts.reduce((s,c)=>s+c.impulse,0)
    contact+=row.contacts.length
    box=Math.max(box,dist(row.box.position,b.position))
    rotation=Math.max(rotation,Math.hypot(...row.box.rotation.map((q,k)=>q-b.rotation[k])))
    const score={tick:i}
    function high(name,v,side=''){
      if(!Number.isFinite(v))throw Error('异常量测 '+name)
      if(!peak[name]||v>peak[name].value)peak[name]={value:v,tick:i,side}
      score[name]=Math.max(score[name]??-Infinity,v)
    }
    for(const chain of chains)for(let k=1;k<chain.length;k++){
      const a=chain[k-1],c=chain[k]
      high('bone',mm(Math.abs(dist(j[a],j[c])-dist(o[a],o[c]))),c)
    }
    for(const key of Object.keys(o)){
      const delta=sub(j[key],o[key])
      high('jointShift',mm(len(delta)),key)
      if(deltas[key])high('extraStep',mm(dist(delta,deltas[key])),key)
      deltas[key]=delta
    }
    high('hip',mm(dist(j.Pelvis,o.Pelvis)))
    const pair=x=>between(legs(x,'Left'),legs(x,'Right'))
    high('legLeg',mm(Math.max(0,-pair(j))))
    high('addedLegLeg',mm(Math.max(0,Math.min(0,pair(o))-pair(j))))
    const arm=x=>between(sides.flatMap(s=>legs(x,s)),sides.flatMap(s=>hands(x,s)))
    high('legArm',mm(Math.max(0,-arm(j))))
    high('addedLegArm',mm(Math.max(0,Math.min(0,arm(o))-arm(j))))
    changed+=Number(score.jointShift>0)
    for(const side of sides){
      const [h,k,a,t]=parts(j,side)
      const p=original.legs[side]
      const {top,low}=legBox(h,k,a,b)
      high('shin',mm(Math.max(0,-low)),side)
      high('thigh',mm(Math.max(0,-top)),side)
      high('shoe',mm(Math.max(0,-gap(a,t,heel,toe,b))),side)
      high('hand',mm(Math.max(0,...hands(j,side).map(([x,y,r])=>-gap(x,y,r,r,b)))),side)
      high('kneeToBody',mm(dist(k,p.actualKnee)),side)
      high('ankleToBody',mm(dist(a,p.actualAnkle)),side)
      high('heelBall',mm(dist(a,p.foot)),side)
      if(p.touch||p.impulse>0){
        loaded++
        high('loadedKnee',mm(dist(k,p.actualKnee)),side)
        high('loadedAnkle',mm(dist(a,p.actualAnkle)),side)
        high('loadedGap',mm(Math.max(0,Math.min(top,low))),side)
      }
      if(oldActor){
        const [u,v,w]=parts(oldActor,side)
        high('legTurnDeg',Math.round(1000*Math.max(angle(sub(k,h),sub(v,u)),angle(sub(a,k),sub(w,v))))/1e3,side)
      }
      if(p.support){
        if(!pin[side])pin[side]=[a,t]
        high('pinDrift',mm(Math.max(...[a,t].map((v,k)=>len(flat(sub(v,pin[side][k])))))),side)
        high('support',mm(Math.max(Math.abs(a[1]-floor(a)-heel),Math.abs(t[1]-floor(t)-toe))),side)
      }else pin[side]=null
      for(let q=0;q<=8;q++){
        const w=q/8,v=mix(a,t,w)
        high('soleBelow',mm(Math.max(0,floor(v)+heel+(toe-heel)*w-v[1])),side)
      }
    }
    oldActor=j
    perTick.push(score)
  }
  return {peak,perTick,changed,loaded,boxMM:mm(box),rotation,contact,impulse}
}
