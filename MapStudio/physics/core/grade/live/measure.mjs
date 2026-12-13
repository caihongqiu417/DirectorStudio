import {createTake} from '../../../index.mjs'
import {bedClearance} from './index.mjs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
export const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
export const max=values=>Math.max(...values)
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
function summary(points){
  const n=points.length
  const mm=points.map(v=>v*1000)
  return {n,min:Math.min(...mm),max:max(mm),meanAbs:mm.reduce((a,v)=>a+Math.abs(v),0)/n,
    over5:mm.filter(v=>Math.abs(v)>5).length,underMinus2:mm.filter(v=>v< -2).length}
}
export function measure(take,{sample,source,bedId,boxId,reference}){
  const id=source.frames[0].actors[0].id,track=source.systems.actors.tracks[id]
  const bed=take.systems.rigid.bodies.find(b=>b.id===bedId)
  const clearance=bedClearance(bed.shapes)
  const rows=[],digests=[],timeline=createTake(take),checks=[24,47,48,0,take.frames.length-1,60]
  try{
    for(let i=0;i<timeline.length;i++){
      const f=timeline.at(i),j=f.actors.find(a=>a.id===id).joints
      if(reference)assert.deepEqual(j,reference.frames[i].after,'动作在进入下游求解时被二次修改 '+i)
      const {cloth,rigid,environment:e}=f.channels
      const pads=[]
      for(const side of ['Left','Right']){
        const support=track.contacts.some(c=>c.kind==='foot'&&c.side===side&&c.start<=i&&i<=c.end)
        const heel=rigid.proxies.find(p=>p.actor===id&&p.joint===side+'Foot')
        for(const kind of ['heel','toe']){
          const joint=side+(kind==='heel'?'Foot':'Toes'),p=j[joint],radius=track.rig[kind]
          const ground=sample(p)
          assert.ok(ground.valid&&ground.body===bedId,'找不到对应真实地面')
          const gap=p[1]-ground.point[1]-radius
          const pad={side,kind,support,gap,normalGap:(p[1]-ground.point[1])*ground.normal[1]-radius,
            collisionGap:clearance(p,radius),surface:ground.surface,face:ground.face}
          if(kind==='heel'){
            const actual=sample(heel.position)
            assert.ok(actual.valid&&actual.body===bedId)
            Object.assign(pad,{rigidGap:clearance(heel.position,radius),
              proxyTerrainGap:heel.position[1]-actual.point[1]-radius,followError:dist(p,heel.position)})
          }
          pads.push(pad)
        }
      }
      const proxies=new Set(rigid.proxies.map(p=>p.id))
      const impulses=id=>rigid.contacts.filter(c=>[c.a,c.b].includes(id)&&[c.a,c.b].some(k=>proxies.has(k)))
        .reduce((s,c)=>s+c.impulse,0)
      const water=e.surfaces.find(s=>s.kind==='water')
      assert.ok(water.height.length===water.nx*water.nz)
      const strip=cloth.items.find(c=>c.kind==='cloth')
      const angle=rigid.joints.find(j=>j.type==='hinge')
      const crate=f.bodies.find(b=>b.id===boxId)
      rows.push({tick:i,pads,angle:angle.value,gateImpulse:impulses(angle.child),boxImpulse:impulses(boxId),
        center:crate.proxies[0].position,wave:water.peak,cloth:strip.metrics.hits,tip:strip.vertices.at(-1),
        clothLimited:cloth.limited,clothPenetration:strip.metrics.penetration,
        actorWet:e.contacts.some(c=>c.actor===id),boxWet:e.contacts.some(c=>c.body===boxId)})
      digests.push(hash(f))
    }
    for(const tick of checks)assert.equal(hash(timeline.at(tick)),digests[tick],'回拖未复现 '+tick)
  }finally{timeline.dispose()}
  const window=fn=>{
    const ticks=rows.filter(fn).map(r=>r.tick)
    return {count:ticks.length,first:ticks[0]??null,last:ticks.at(-1)??null}
  }
  const pads=rows.flatMap(r=>r.pads),active=pads.filter(p=>p.support)
  const heels=pads.filter(p=>p.kind==='heel')
  const stats=(data,key)=>summary(data.map(p=>p[key]))
  return {rows,result:{hash:hash(digests),checks,frameCount:rows.length,
    mm:{terrainSupport:stats(active,'gap'),terrainAll:stats(pads,'gap'),normalSupport:stats(active,'normalGap'),
      boxSupport:stats(active,'collisionGap'),boxAll:stats(pads,'collisionGap'),
      solvedHeelToBoxes:stats(heels,'rigidGap'),solvedHeelToTerrain:stats(heels,'proxyTerrainGap'),
      followError:stats(heels,'followError'),supportFollow:stats(heels.filter(p=>p.support),'followError')},
    gate:window(r=>r.gateImpulse>1e-7),maxAngleDeg:max(rows.map(r=>r.angle))*180/Math.PI,
    cloth:window(r=>r.cloth.length),limited:window(r=>r.clothLimited),maxClothPenetrationMM:1000*max(rows.map(r=>r.clothPenetration)),
    box:window(r=>r.boxImpulse>1e-7),boxEnd:rows.at(-1).center,
    boxWet:window(r=>r.boxWet),actorWet:window(r=>r.actorWet),peakWaveMM:1000*max(rows.map(r=>r.wave))}}
}
