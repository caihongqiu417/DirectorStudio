import assert from 'node:assert/strict'
import {Quaternion} from 'three'
import {sub,dist,dot,unit,clamp} from '../../../actors/math.mjs'
import {max} from '../recheck/index.mjs'
import {segmentGap} from '../recheck/fit/gap.mjs'
import {extract,displayFrame} from './index.mjs'
import {hash} from '../recheck/replay.mjs'
import {createTake} from '../../../index.mjs'

function leg(actor,side){
  const [a,b,c,d]=['Thigh','Shin','Foot','Toes'].map(k=>actor.joints[side+k])
  const q=k=>new Quaternion(...actor.rotations[side+k]).normalize()
  const bend=180/Math.PI*Math.acos(clamp(dot(unit(sub(c,b)),unit(sub(d,c))),-1,1))
  return {a,b,c,d,bend,lengths:[dist(a,b),dist(b,c)],ankle:q('Shin').invert().multiply(q('Foot'))}
}

export function poseStats(before,after,id){
  const rows=[],last={}
  for(const [tick,frame] of before.frames.entries()){
    const active=t=>t.frames[tick].actors.find(a=>a.id===id)
    const a=active(before),b=active(after)
    for(const key of Object.keys(a.joints))if(!['LeftShin','RightShin'].includes(key))
      assert.deepEqual(a.joints[key],b.joints[key])
    for(const side of ['Left','Right']){
      const u=leg(a,side),v=leg(b,side)
      const err=sub(v.b,u.b),q=u.ankle.clone().invert().multiply(v.ankle)
      const old=last[side]
      rows.push({tick,side,lengthMM:max(u.lengths.map((n,k)=>Math.abs(n-v.lengths[k])))*1000,
        kneeMM:dist(v.b,u.b)*1000,deltaMM:old?dist(err,old.err)*1000:0,
        bend:Math.abs(v.bend-u.bend),angular:u.ankle.angleTo(v.ankle)*180/Math.PI,
        deltaDeg:old?q.angleTo(old.q)*180/Math.PI:0})
      last[side]={err,q}
    }
  }
  return Object.fromEntries(['lengthMM','kneeMM','deltaMM','bend','angular','deltaDeg']
    .map(k=>[k,max(rows.map(p=>p[k]))]))
}

export function capture(source,opts,expected,layer){
  const t=createTake(source),samples=[],digests=[],rendered=[],probes=[]
  try{
    for(let i=0;i<t.length;i++){
      const f=t.at(i)
      const r=extract(f,opts)
      samples.push(r)
      digests.push(hash(f))
      if(!layer)continue
      const view=displayFrame(f,layer)
      assert.equal(hash({...view,actors:f.actors}),digests[i])
      rendered.push(hash(view))
      for(const [side,p] of Object.entries(r.legs)){
        const knee=view.actors.find(a=>a.id===opts.id).joints[side+'Shin']
        const radius=opts.radii[side]
        const gap=q=>1000*segmentGap(q,p.ankle,radius,radius,r.box)
        probes.push({tick:i,side,before:gap(p.knee),after:gap(knee),
          beforeError:1000*dist(p.actualKnee,p.knee),afterError:1000*dist(p.actualKnee,knee),
          shift:1000*dist(knee,p.knee),touch:p.touch,impulse:p.impulse})
      }
    }
    assert.equal(hash(digests),expected.digest)
    if(!layer)return samples
    for(const i of [expected.targetShin.tick,0,t.length-1]){
      const f=t.at(i)
      assert.equal(hash(displayFrame(f,layer)),rendered[i])
      assert.equal(hash(displayFrame(f,null)),digests[i])
    }
    const worst=(key,sign)=>probes.reduce((a,b)=>sign*a[key]>=sign*b[key]?a:b)
    const contacts=probes.filter(p=>p.touch&&p.impulse>1e-7)
    return {probes,summary:{before:worst('before',-1),after:worst('after',-1),
      peakKnee:worst('afterError',1),largestSeparationMM:contacts.length?max(contacts.map(p=>p.after)):null,
      originalSeparationMM:contacts.length?max(contacts.map(p=>p.before)):null,renderHash:hash(rendered)}}
  }finally{t.dispose()}
}
