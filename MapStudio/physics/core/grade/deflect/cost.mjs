import {sub,dist,len,dot,flat} from '../../../actors/math.mjs'
const horizontal=(p,q)=>1000*len(flat(sub(p,q)))
const sides=['Left','Right']
const lengths=j=>sides.flatMap(s=>['Thigh','Shin','Foot'].map((part,i)=>
  dist(j[s+part],j[s+['Shin','Foot','Toes'][i]])))
const peak=(series,op=Math.max)=>{
  const value=op(...series)
  return {value,tick:series.indexOf(value)}
}
function stats(frames,axis,fps){
  const joints=frames.map(f=>f.joints)
  const samples=(bone,fn)=>joints.map((j,i)=>i?fn(j[bone],joints[i-1][bone]):0)
  const limb={}
  for(const bone of ['Pelvis','RightShin','LeftShin','RightFoot','LeftFoot']){
    const deltas=samples(bone,(a,b)=>dist(a,b)*fps)
    limb[bone]=peak(deltas)
  }
  const cross=joints.map(j=>1000*dot(sub(j.LeftFoot,j.RightFoot),axis))
  return {speed:limb,stanceWidth:[Math.min(...cross),Math.max(...cross)],kneeMM:peak(joints.map(j=>
    dist(j.RightShin,j.LeftShin)*1000),Math.min)}
}

export function cost(original,newer,plan){
  if(original.frames.length!==newer.frames.length||original.fps!==newer.fps)throw Error('时基不一致')
  const a=original.frames,b=newer.frames
  const first=a.findIndex((r,i)=>JSON.stringify(r.joints)!==JSON.stringify(b[i].joints))
  const boneMM=1000*Math.max(...b.map(({joints},i)=>{
    const before=lengths(a[i].joints)
    return Math.max(...lengths(joints).map((v,k)=>Math.abs(v-before[k])))
  }))
  const shift=bone=>b.map(({joints},i)=>horizontal(joints[bone],a[i].joints[bone]))
  const pelvis=shift('Pelvis')
  const peakBox=peak(b.map((f,i)=>horizontal(f.box.position,a[i].box.position)))
  return {boneMM,first,peakBox,peakPelvis:peak(pelvis),lastPelvis:pelvis.at(-1),feet:sides.map(s=>peak(shift(s+'Foot'))),
    before:stats(a,plan.axis,original.fps),after:stats(b,plan.axis,newer.fps)}
}
