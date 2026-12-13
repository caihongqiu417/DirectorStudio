import assert from 'node:assert/strict'
import {createTake} from '../../../index.mjs'
import {add,sub,mul,dist,rotate,inv} from '../../../actors/math.mjs'
import {hash} from '../recheck/replay.mjs'
import {sphereBoxGap,horizontal,max,range} from '../recheck/index.mjs'
import {segmentGap} from '../recheck/fit/gap.mjs'
import {projectFloor} from '../recheck/fit/case.mjs'

const sides=['Left','Right']
const mm=x=>x*1000
const includes=(contact,key)=>contact.a===key||contact.b===key
const min=xs=>-max(xs.map(x=>-x))
const peak=(points,k,sign=1)=>{
  const p=points.reduce((a,b)=>sign*a[k]>=sign*b[k]?a:b)
  return {tick:p.tick,side:p.side,value:p[k]}
}
const world=(body,offset)=>add(body.position,rotate(body.rotation,offset))

export function audit(take,{reverse=true}={}){
  const {id,bedId,supports}=take.metadata.grade
  const rig=take.systems.actors.tracks[id].rig
  const sample=projectFloor(take)
  const height=(p,r)=>{
    const hit=sample(p)
    assert.ok(hit.valid&&hit.unit==='m'&&hit.body===bedId)
    return mm(p[1]-r-hit.point[1])
  }
  const bodyIds=new Set(take.systems.environment.probes.map(p=>p.body).filter(Boolean))
  assert.equal(bodyIds.size,1)
  const [boxId]=bodyIds
  const specs=take.systems.rigid.proxies.filter(p=>p.actor===id)
  const rows=[],digests=[]
  const timeline=createTake(take)
  function inspect(f){
    const r=f.channels.rigid,e=f.channels.environment
    const actor=f.actors.find(a=>a.id===id)
    const box=f.bodies.find(b=>b.id===boxId).proxies
    assert.ok(box.length===1&&box[0].kind==='box')
    assert.deepEqual(actor.joints,take.frames[f.tick].actors.find(a=>a.id===id).joints)
    const contact=key=>r.contacts.find(c=>includes(c,key)&&includes(c,boxId))
    const feet=sides.map(side=>{
      const spec=k=>specs.find(p=>p.joint===side+k)
      const foot=spec('Foot'),shin=spec('Shin')
      const p=r.proxies.find(x=>x.id===foot.id),q=r.proxies.find(x=>x.id===shin.id)
      const [a,b,c]=['Shin','Foot','Toes'].map(k=>actor.joints[side+k])
      const half=dist(a,b)/2,realKnee=world(q,[0,-half,0]),realAnkle=world(q,[0,half,0])
      const shaftEnd=world(q,[0,2*(shin.halfHeight??half)-half,0])
      const toeLocal=rotate(inv(actor.rotations[foot.joint]),sub(c,b))
      const realToe=world(p,toeLocal)
      const shapes=foot.shapes??[{radius:foot.radius,offset:[0,0,0]}]
      const balls=shapes.map(s=>({point:world(p,s.offset),radius:s.radius}))
      const boxGaps=balls.map(s=>mm(sphereBoxGap(s.point,s.radius,box[0])))
      const ground=balls.map(s=>height(s.point,s.radius))
      const footHit=contact(foot.id),shinHit=contact(shin.id)
      const point={tick:f.tick,side,support:supports.some(c=>c.side===side&&f.tick>=c.start&&f.tick<=c.end),
        heel:p.position,toe:realToe,heelTarget:b,toeTarget:c,kneeTarget:a,
        heelError:mm(p.error),kneeError:mm(dist(realKnee,a)),ankleError:mm(dist(realAnkle,b)),
        split:mm(dist(realAnkle,p.position)),toeError:mm(dist(realToe,c)),
        heelGround:ground[0],footGround:min(ground),toeGround:height(realToe,rig.toe),
        calfGround:height(shaftEnd,shin.radius),targetFloor:Math.max(Math.abs(height(b,rig.heel)),Math.abs(height(c,rig.toe))),
        targetHeel:mm(sphereBoxGap(b,rig.heel,box[0])),targetToe:mm(sphereBoxGap(c,rig.toe,box[0])),
        targetSole:mm(segmentGap(b,c,rig.heel,rig.toe,box[0])),targetShin:mm(segmentGap(a,b,shin.radius,shin.radius,box[0])),
        actualFoot:min(boxGaps),actualShin:mm(segmentGap(realKnee,shaftEnd,shin.radius,shin.radius,box[0])),
        actualHeel:boxGaps[0],nearest:boxGaps.indexOf(min(boxGaps)),
        soleEnvelope:mm(segmentGap(p.position,realToe,rig.heel,rig.toe,box[0])),
        footImpulse:footHit?.impulse??0,shinImpulse:shinHit?.impulse??0,
        footEnd:footHit?.atEnd??false,shinEnd:shinHit?.atEnd??false}
      point.forward=point.footEnd&&point.footImpulse>1e-7&&point.actualHeel>.2&&point.actualFoot<=.21&&point.nearest>0
      return point
    })
    const strip=f.channels.cloth.items.find(c=>c.kind==='cloth')
    const water=e.surfaces.find(s=>s.kind==='water')
    assert.equal(water.height.length,water.nx*water.nz)
    return {tick:f.tick,feet,center:box[0].position,rotation:box[0].rotation,
      wet:e.contacts.some(c=>c.actor===id),boxWet:e.contacts.some(c=>c.body===boxId),wave:mm(water.peak),
      clothHits:strip.metrics.hits.length,vertices:hash(strip.vertices),
      gate:r.joints.find(j=>j.type==='hinge').value,
      gateHit:r.contacts.some(c=>includes(c,r.joints.find(j=>j.type==='hinge').child)&&c.impulse>1e-7&&specs.some(p=>includes(c,p.id))),
      impulse:feet.reduce((n,p)=>n+p.footImpulse+p.shinImpulse,0)}
  }
  const start=performance.now()
  try{
    for(let i=0;i<timeline.length;i++){
      const f=timeline.at(i)
      rows.push(inspect(f))
      digests.push(hash(f))
    }
    const points=rows.flatMap(r=>r.feet)
    const stance=points.filter(p=>p.support)
    const windows=supports.map(({start,end,side})=>{
      const span=stance.filter(p=>p.side===side&&p.tick>=start&&p.tick<=end)
      const drift=k=>mm(max(span.map(p=>horizontal(span[0][k],p[k]))))
      return {side,start,end,heel:drift('heel'),toe:drift('toe'),target:Math.max(drift('heelTarget'),drift('toeTarget'))}
    })
    const result={frames:rows.length,digest:hash(digests),ms:performance.now()-start,windows,
      stance:{heelDrift:max(windows.map(w=>w.heel)),toeDrift:max(windows.map(w=>w.toe)),targetDrift:max(windows.map(w=>w.target)),
        targetGap:max(stance.map(p=>p.targetFloor)),heelGap:range(stance.map(p=>p.heelGround)),
        toeGap:range(stance.map(p=>p.toeGround)),follow:max(stance.map(p=>p.heelError))},
      boxTravel:mm(horizontal(rows[0].center,rows.at(-1).center)),
      travelXZ:[0,2].map(i=>mm(rows.at(-1).center[i]-rows[0].center[i])),
      boxImpulse:rows.reduce((s,r)=>s+r.impulse,0),hitTicks:rows.filter(r=>r.impulse>1e-7).map(r=>r.tick),
      wavePeak:max(rows.map(r=>r.wave)),wet:rows.filter(r=>r.wet).length,boxWet:rows.filter(r=>r.boxWet).length,
      cloth:hash(rows.map(r=>r.vertices)),gate:hash(rows.map(r=>r.gate)),forwardContacts:points.filter(p=>p.forward).map(p=>[p.tick,p.side,p.nearest]),
      clothTicks:rows.filter(r=>r.clothHits>0).map(r=>r.tick),gateTicks:rows.filter(r=>r.gateHit).map(r=>r.tick),
      finalDegrees:rows.at(-1).gate*180/Math.PI}
    for(const key of ['footImpulse','shinImpulse'])result[key]=points.reduce((n,p)=>n+p[key],0)
    for(const key of ['heelError','toeError','kneeError','ankleError','split'])result[key]=peak(points,key)
    for(const key of ['targetToe','targetHeel','targetSole','targetShin','actualFoot','actualShin','soleEnvelope',
      'footGround','calfGround'])result[key]=peak(points,key,-1)
    if(reverse){
      const seeks=[...new Set([rows.length-1,result.targetShin.tick,result.targetSole.tick,result.heelError.tick,0])].sort((a,b)=>b-a)
      for(const i of seeks)assert.equal(hash(timeline.at(i)),digests[i],'回拖状态发生变化 '+i)
      result.seeks=seeks
    }
    return {result,rows}
  }finally{timeline.dispose()}
}
