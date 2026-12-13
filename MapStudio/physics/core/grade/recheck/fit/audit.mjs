import {Quaternion} from 'three'
import {dist,sub,unit,dot,clamp,mix} from '../../../../actors/math.mjs'
import {sphereBoxGap,horizontal,max,range} from '../index.mjs'
import {segmentGap} from './gap.mjs'

const rad=180/Math.PI
const turn=(a,b)=>a.angleTo(b)*rad
const relative=(a,b)=>a.clone().invert().multiply(b)
const delta=(p,q)=>p.map((v,k)=>v-q[k])
const sides=['Left','Right']
const mm=x=>1000*x
const highest=(rows,key)=>rows.reduce((a,b)=>a[key]>b[key]?a:b)
const lowest=(rows,key)=>rows.reduce((a,b)=>a[key]<b[key]?a:b)
const legs=(actor,side)=>['Thigh','Shin','Foot','Toes'].map(k=>actor.joints[side+k])

function sampleFrame(actor,box,side,{rig,shin,sample}){
  const [a,b,c,d]=legs(actor,side)
  const q=k=>new Quaternion(...actor.rotations[side+k]).normalize()
  const ankle=relative(q('Shin'),q('Foot'))
  const bend=rad*Math.acos(clamp(dot(unit(sub(c,b)),unit(sub(d,c))),-1,1))
  const lengths=[dist(a,b),dist(b,c),dist(c,d)]
  const gaps=[]
  for(let s=0;s<=16;s++){
    const t=s/16,p=mix(c,d,t),hit=sample(p)
    if(!hit.valid||hit.unit!=='m')throw Error('无法测量脚掌离地间隙')
    gaps.push(mm(p[1]-hit.point[1]-rig.heel+t*(rig.heel-rig.toe)))
  }
  return {bend,lengths,ankle:ankle.toArray(),
    heelBox:mm(sphereBoxGap(c,rig.heel,box)),toeBox:mm(sphereBoxGap(d,rig.toe,box)),
    soleBox:mm(segmentGap(c,d,rig.heel,rig.toe,box)),shinBox:mm(segmentGap(b,c,shin,shin,box)),
    heelGround:gaps[0],toeGround:gaps.at(-1),floor:Math.min(...gaps)}
}

export function audit(params,fitted,actual){
  const {actors,boxes,supports}=params
  const rows=[]
  for(const side of sides){
    let last=null
    for(const [tick,actor] of actors.entries()){
      const before=sampleFrame(actor,boxes[tick],side,params)
      const after=sampleFrame(fitted[tick],boxes[tick],side,params)
      const original=legs(actor,side),visual=legs(fitted[tick],side)
      const index=side+'Foot'
      const correction=visual.map((p,k)=>sub(p,original[k]))
      const qa=new Quaternion(...before.ankle),qb=new Quaternion(...after.ankle)
      const diff=relative(qa,qb)
      const step=correction.map((v,k)=>last?mm(dist(v,last.correction[k])):0)
      const poseStep=key=>last?max([1,2,3].map(k=>mm(dist(key[k],key===original?last.original[k]:last.visual[k])))):0
      const row={tick,side,before,after,stance:supports.some(s=>s.side===side&&tick>=s.start&&tick<=s.end),
        lengthError:mm(max(delta(after.lengths,before.lengths).map(Math.abs))),
        gapChange:Math.max(Math.abs(after.heelGround-before.heelGround),Math.abs(after.toeGround-before.toeGround)),
        worseFloor:Math.max(0,Math.min(0,before.floor)-after.floor),
        worseShin:Math.max(0,Math.min(0,before.shinBox)-after.shinBox),
        bendChange:Math.abs(after.bend-before.bend),rotationChange:turn(qa,qb),
        bendStepChange:last?Math.abs((after.bend-before.bend)-(last.after.bend-last.before.bend)):0,
        rotationStepChange:last?turn(diff,last.diff):0,
        rotationStepBefore:last?turn(qa,last.qa):0,rotationStepAfter:last?turn(qb,last.qb):0,
        footShift:mm(Math.max(dist(visual[2],original[2]),dist(visual[3],original[3]))),
        kneeShift:mm(dist(visual[1],original[1])),kneeStep:step[1],footStep:Math.max(step[2],step[3]),
        maxStepBefore:poseStep(original),maxStepAfter:poseStep(visual),
        proxyBefore:mm(dist(original[2],actual[tick][index])),proxyAfter:mm(dist(visual[2],actual[tick][index]))}
      rows.push(row)
      last={before,after,qa,qb,diff,correction,original,visual}
    }
  }
  const windows=supports.map(({side,start,end})=>{
    const drift=track=>max(['Foot','Toes'].flatMap(k=>track.slice(start,end+1)
      .map(a=>mm(horizontal(a.joints[side+k],track[start].joints[side+k])))))
    return {side,start,end,before:drift(actors),after:drift(fitted)}
  })
  const summary={windows}
  for(const key of Object.keys(rows[0]).filter(k=>k!=='tick'&&typeof rows[0][k]==='number')){
    const {side,tick,[key]:value}=highest(rows,key)
    summary[key]={value,side,tick}
  }
  for(const name of ['before','after']){
    const data=rows.map(row=>({...row[name],tick:row.tick,side:row.side,stance:row.stance}))
    const v={bend:range(data.map(r=>r.bend)),supportGap:range(data.filter(r=>r.stance).flatMap(r=>[r.heelGround,r.toeGround]))}
    for(const key of ['heelBox','toeBox','soleBox','shinBox','floor']){
      const {tick,side,[key]:value}=lowest(data,key)
      v[key]={value,tick,side}
    }
    summary[name]=v
  }
  return {rows,summary}
}
