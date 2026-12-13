import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync,writeFileSync } from 'node:fs'
import { createTimeline } from '../core/index.mjs'
import { createSystem } from './index.mjs'
import { rehearsal,project,validate,surfaces } from './stage.mjs'
import { digest,reviewFolder } from './record.mjs'

const dir=reviewFolder()
const save=(name,value)=>writeFileSync(join(dir,name+'.json'),JSON.stringify(value))
const original=project(), edited=structuredClone(original)
edited.shots[0].sweep=0.135
edited.shots[1].reach=0.765
edited.shots[2].rise=0.135
edited.shots[3].mass=0.42
const disabled=structuredClone(original)
disabled.shots[2].enabled=false
disabled.shots[3].enabled=false
const results={}
const file=process.argv[2]==='--project' ? process.argv[3] : null
if (process.argv[2]==='--project') assert(file,'missing project path')
const docs=file ? {custom:validate(JSON.parse(readFileSync(file,'utf8')))} : {original,edited,disabled}
for (const [version,doc] of Object.entries(docs)) {
  if (!file) save(version,validate(doc))
  for (const shot of doc.shots) {
    if (version==='disabled' && shot.enabled==null) continue
    const label=version+'-'+shot.type
    if (!file && process.argv.length>2 && !process.argv.slice(2).includes(label)) continue
    const {track,append,system}=rehearsal(shot)
    let checkpoint, maxSelf=0,maxInter=0,maxAnchor=0,maxEdge=0,peakForce=0,peakHeight=0
    const at=Math.floor(shot.frames/2)
    const skin=[],times=[]
    for (let k=0;k<shot.frames;k++) {
      if (k===at) checkpoint=JSON.parse(JSON.stringify(system.snapshot()))
      const t=performance.now()
      const f=append()
      times.push(performance.now()-t)
      assert(!f.limited)
      for (const item of f.items) {
        assert.equal(item.metrics.pinError,0)
        maxEdge=Math.max(maxEdge,item.metrics.maxStretch)
      }
      if (f.selfCollision) {
        maxSelf=Math.max(maxSelf,f.selfCollision.self.penetration)
        maxInter=Math.max(maxInter,f.selfCollision.inter.penetration)
      }
      if (f.coupling) {
        maxAnchor=Math.max(maxAnchor,f.coupling.maxError)
        peakForce=Math.max(peakForce,f.coupling.peakForce)
        peakHeight=Math.max(peakHeight,f.bodies[0].position[1])
      }
      skin.push(surfaces(track,k))
    }
    const flat=skin.flat()
    const surface=flat.length ? {
      minDistance:Math.min(...flat.map(v=>v.minDistance)),
      minClearance:Math.min(...flat.map(v=>v.minClearance)),
      maxIntersect:Math.max(...flat.map(v=>v.intersectingFaces)),
      overlapFrames:skin.flatMap((rows,i)=>rows.some(v=>v.intersectingFaces || v.insideFaces)?[i]:[])
    } : null
    const check=(f,bodies,cloth)=>{
      assert.deepEqual(bodies,f.bodies)
      assert.deepEqual(cloth.items.map(({id,vertices,metrics})=>({id,vertices,metrics})),f.items)
      assert.deepEqual(cloth.coupling,f.coupling)
      if (track.config.selfCollision) assert.deepEqual(cloth.selfCollision,f.selfCollision)
    }
    system.restore(checkpoint)
    for (const f of track.frames.slice(at)) {
      const out=system.step(f.frame)
      check(f,out.bodies??[],out.channels.cloth)
    }
    if (version==='original') {
      const timeline=createTimeline({fps:30,length:shot.frames,interval:18,maxCheckpoints:3,
        systems:{cloth:createSystem(track.config)},sample:i=>track.frames[i].frame})
      for (const k of [shot.frames-1,at,0]) {
        const output=timeline.at(k), f=track.frames[k]
        check(f,output.bodies.filter(b=>f.bodies.some(x=>x.id===b.id)),output.channels.cloth)
      }
      timeline.dispose()
    }
    const meanMs=times.reduce((a,b)=>a+b,0)/times.length
    results[label]={frames:shot.frames,hash:digest(track.frames),surface,maxSelf,maxInter,maxAnchor,maxEdge,peakForce,peakHeight,
      replayed:shot.frames-at,meanMs,p95Ms:times.sort((a,b)=>a-b)[Math.floor(times.length*0.95)]}
    save(label+'-track',track)
    save(label+'-skin',skin)
    save(label+'-results',results[label])
    console.log(label,'surface',surface?.minClearance,surface?.overlapFrames.length,'self',maxSelf,'inter',maxInter,'joint',maxAnchor,'height',peakHeight)
  }
}
if (file) save('custom-results',results)
if (process.argv.length===2) {
  const baseline=results['original-layers'], off=results['disabled-layers']
  assert(baseline.maxSelf<1e-5 && baseline.maxInter<1e-5)
  assert(off.maxSelf>0.03 && off.maxInter>0.03)
  assert(results['original-lift'].peakHeight-results['disabled-lift'].peakHeight>0.25)
  assert(results['edited-lift'].peakForce>results['original-lift'].peakForce)
  for (const r of Object.values(results)) {
    assert(!r.surface?.overlapFrames.length)
    assert(r.maxAnchor<1e-4)
  }
  save('stage-results',results)
}
