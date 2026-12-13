import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createTake} from '../../../index.mjs'
import {corridorSample} from '../corridor.mjs'
import {horizontal,distance,max,sphereBoxGap,supportStats} from './index.mjs'

export const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const sides=['Left','Right']
const mm=x=>1000*x
const names=['box','gate','cloth','actorWet','boxWet']
const peak=(a,key)=>a.reduce((p,v)=>p[key]>=v[key]?p:v)
const sameIDs=(c,id)=>c.a===id||c.b===id

function floor(take){
  const {grade,sceneBase}=take.metadata
  const mesh=take.systems.scene.scene.meshes[grade.geometry.excerpt]
  assert.equal(mesh.source,grade.geometry.original)
  const {positions,indices}=mesh.primitives[0]
  assert.equal(mesh.sourceFaces.length*3,indices.length)
  const triangles=mesh.sourceFaces.map(([pi,face],i)=>({pi,face,points:[0,1,2].map(k=>{
    const j=3*indices[3*i+k]
    return positions.slice(j,j+3)
  })}))
  return corridorSample({triangles,id:grade.bedId,revision:sceneBase,geometry:mesh.source})
}

function reading(take){
  const {id,bedId,supports}=take.metadata.grade
  const rig=take.systems.actors.tracks[id].rig
  const sample=floor(take)
  const ids=new Set(take.systems.environment.probes.map(p=>p.body).filter(Boolean))
  assert.equal(ids.size,1,'请指定唯一受水域影响的箱体')
  const [boxId]=ids
  const pad=(point,radius,box)=>{
    const hit=sample(point)
    assert.ok(hit.valid&&hit.body===bedId&&hit.unit==='m','脚下地形无效')
    return {point,gapMM:mm(point[1]-hit.point[1]-radius),face:hit.sourceFace.face,
      boxMM:mm(sphereBoxGap(point,radius,box))}
  }
  return f=>{
    const {rigid,environment,cloth}=f.channels
    const actor=f.actors.find(a=>a.id===id)
    const proxies=rigid.proxies.filter(p=>p.actor===id)
    const box=f.bodies.find(b=>b.id===boxId).proxies
    assert.ok(box.length===1&&box[0].kind==='box','需要单个带旋转的箱体')
    const water=environment.surfaces.filter(s=>s.kind==='water')
    const strips=cloth.items.filter(i=>i.kind==='cloth')
    const gates=rigid.joints.filter(j=>j.type==='hinge')
    assert.ok(water.length===1&&strips.length===1&&gates.length===1,'需一个水域、一幅挂布和一扇铰门')
    assert.equal(water[0].height.length,water[0].nx*water[0].nz)
    const impulse=(body,active=proxies)=>rigid.contacts.filter(c=>sameIDs(c,body)&&active.some(p=>sameIDs(c,p.id)))
      .reduce((s,c)=>s+c.impulse,0)
    const feet={}
    for(const side of sides){
      const heel=actor.joints[side+'Foot'],toe=actor.joints[side+'Toes']
      const proxy=proxies.find(p=>p.joint===side+'Foot')
      assert.ok(distance(proxy.desired,heel)<1e-6,'脚跟代理必须以脚关节为中心')
      feet[side]={heel:pad(heel,rig.heel,box[0]),toe:pad(toe,rig.toe,box[0]),
        proxy:pad(proxy.position,rig.heel,box[0]),followMM:mm(distance(heel,proxy.position)),
        heelImpulseNs:impulse(boxId,[proxy]),stance:supports.some(c=>c.side===side&&c.start<=f.tick&&f.tick<=c.end)}
    }
    const hits={box:impulse(boxId)>1e-7,gate:impulse(gates[0].child)>1e-7,
      cloth:strips[0].metrics.hits.length>0,
      actorWet:environment.contacts.some(c=>c.actor===id),boxWet:environment.contacts.some(c=>c.body===boxId)}
    return {tick:f.tick,feet,hits,boxCenter:box[0].position,rotation:box[0].rotation,angle:gates[0].value,
      limited:cloth.limited,tip:strips[0].vertices.at(-1),waveMM:mm(water[0].peak),
      vertices:strips[0].vertices,field:water[0].height,digest:hash(f)}
  }
}

function summary(rows,take,name){
  const windows=supportStats(rows,take.metadata.grade.supports)
  const all=rows.flatMap(row=>sides.map(side=>({side,tick:row.tick,...row.feet[side]})))
  const deepest=k=>all.reduce((a,b)=>a[k].boxMM<=b[k].boxMM?a:b)
  const contacts=Object.fromEntries(names.map(k=>[k,rows.filter(r=>r.hits[k]).map(r=>r.tick)]))
  const gap=k=>max(windows.flatMap(w=>w[k].gapMM.map(Math.abs)))
  const drift=k=>max(windows.map(w=>w[k].driftMM))
  return {name,frames:rows.length,fps:take.fps,digest:hash(rows.map(r=>r.digest)),windows,contacts,
    counts:Object.fromEntries(names.map(k=>[k,contacts[k].length])),
    translationMM:[0,2].map(i=>mm(rows.at(-1).boxCenter[i]-rows[0].boxCenter[i])),
    displacementMM:mm(horizontal(rows.at(-1).boxCenter,rows[0].boxCenter)),
    highestWaveMM:max(rows.map(r=>r.waveMM)),limited:rows.some(r=>r.limited),
    heelIntrusionMM:Math.max(0,-deepest('heel').heel.boxMM),toeIntrusionMM:Math.max(0,-deepest('toe').toe.boxMM),
    proxyIntrusionMM:Math.max(0,-deepest('proxy').proxy.boxMM),deepestToe:deepest('toe'),
    worst:peak(all,'followMM'),followMM:max(all.map(p=>p.followMM)),
    stanceDriftMM:max(['proxy','heel','toe'].map(drift)),stanceGapMM:max(['proxy','heel','toe'].map(gap)),
    driftMM:{heel:drift('heel'),toe:drift('toe'),proxy:drift('proxy')},
    gapMM:{heel:gap('heel'),toe:gap('toe'),proxy:gap('proxy')},
    stanceFollowMM:max(windows.map(w=>w.maxFollowMM))}
}

// Restore each block from the previous physical checkpoint. Consume its
// frames backwards after causal forward integration, as in a cached viewer.
export function replay(take,name,{reverse=true}={}){
  const read=reading(take),timeline=createTake(take),rows=[]
  try{
    for(let i=0;i<timeline.length;i++)rows.push(read(timeline.at(i)))
    const report=summary(rows,take,name)
    if(reverse){
      const chunk=take.interval??Math.max(1,Math.round(take.fps))
      const order=[]
      for(let last=timeline.length-1;last>=0;){
        const first=Math.floor(last/chunk)*chunk
        const cache=[]
        for(let i=first;i<=last;i++)cache.push(hash(timeline.at(i)))
        for(let i=last;i>=first;i--){
          assert.equal(cache[i-first],rows[i].digest,'反向回看不一致 '+i)
          order.push(i)
        }
        last=first-1
      }
      const seeks=[...new Set([timeline.length-1,report.worst.tick,report.deepestToe.tick,
        ...report.windows.map(w=>w.start),0])].sort((a,b)=>b-a)
      for(const t of seeks)assert.equal(hash(timeline.at(t)),rows[t].digest,'独立回拖不一致 '+t)
      report.reverse={chunk,verified:order.length,seeks}
    }
    return {report,rows}
  }finally{timeline.dispose()}
}

export function compare(a,b){
  assert.equal(a.length,b.length)
  const values=a.map((p,i)=>{
    const q=b[i]
    assert.equal(p.tick,q.tick)
    assert.equal(p.vertices.length,q.vertices.length)
    assert.equal(p.field.length,q.field.length)
    return {tick:p.tick,boxMM:mm(distance(p.boxCenter,q.boxCenter)),
      clothMM:mm(max(p.vertices.map((v,k)=>distance(v,q.vertices[k])))),
      waterMM:mm(max(p.field.map((v,k)=>Math.abs(v-q.field[k])))),different:p.digest!==q.digest}
  })
  const worst=k=>{const row=peak(values,k);return {tick:row.tick,mm:row[k]}}
  return {box:worst('boxMM'),cloth:worst('clothMM'),water:worst('waterMM'),
    changed:values.filter(v=>v.different).length}
}
