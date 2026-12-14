import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {signature} from './index.mjs'
import {compare} from '../legclear/measure.mjs'
import {dist,flat,sub,len,dot,clamp} from '../../../actors/math.mjs'

const [name,...pairs]=process.argv.slice(2)
assert(name&&pairs.length>=4&&pairs.length%2===0,'需要片名、原件和至少一组预览及相应整面核验目录')
const read=async(d,k,z=false)=>{
  const b=await readFile(join(d,k+'.json'+(z?'.gz':'')))
  return JSON.parse(z?gunzipSync(b):b)
}
const runs=[]
for(let i=0;i<pairs.length;i+=2){
  const dir=pairs[i],audit=pairs[i+1],take=await read(dir,name+'.take'),raw=await read(dir,name)
  const steps=await read(dir,name+'.steps'),rows=await read(audit,'rows',true)
  const [s,strict,bed,bounds,sustain]=await Promise.all(
    ['summary','strict','bed','bounds','sustain'].map(k=>read(audit,k)))
  const record=(await read(dir,'report')).records.find(v=>v.name===name)
  assert.equal(await signature(take),record.token)
  assert.equal(record.token,raw.source)
  assert.equal(await signature(raw),record.proof)
  assert.equal(await signature(steps),record.steps)
  for(const report of [s,bed,bounds,sustain]){
    assert.equal(report.source,record.token)
    assert.equal(report.proof,record.proof)
  }
  assert(bounds.complete&&!bounds.visibleMismatch.length&&!s.quick)
  assert.equal(rows.length,1+(take.frames.length-1)*s.hz/s.fps)
  const samples=steps.filter(r=>r.time>=0)
  assert.equal(rows.length,samples.length)
  assert(rows.every((r,i)=>r.timeFrame===samples[i].time))
  if(i){
    const a=runs[0]
    assert.equal(take.metadata.loadpulse.source,a.raw.source)
    assert.equal(take.metadata.loadpulse.proof,a.s.proof)
    assert.equal(take.metadata.loadpulse.summary,await signature(a.s))
    assert.equal(a.s.id,s.id)
    assert.equal(a.s.boxId,s.boxId)
    assert.equal(a.bounds.glb,bounds.glb)
    assert.deepEqual(take.systems,a.take.systems)
    assert.deepEqual(take.metadata.grade.supports,a.take.metadata.grade.supports)
  }
  runs.push({take,raw,s,strict,bed,bounds,rows,samples,sustain})
}

const ref=runs[0],focus=runs[1].take.metadata.loadpulse.plan
const {w}=focus.peak
const left=w.start,right=w.end,tail=ref.take.metadata.grade.supports.at(-1)
const sum=a=>a.reduce((x,y)=>x+y,0)
const total=r=>sum(Object.values(r.impulse))
const max=(a,key)=>a.reduce((p,q)=>q[key]>p[key]?q:p)
const min=(a,key)=>a.reduce((p,q)=>q[key]<p[key]?q:p)

function report({take,raw,s,strict,bed,bounds,rows,samples,sustain}){
  const move=compare(ref.raw,raw)
  const {cutoffNs}=sustain.windows
  const window=(from,to)=>{
    const sample=rows.filter(r=>r.timeFrame>=from&&r.timeFrame<=to)
    const active=sample.filter(r=>total(r)>=cutoffNs)
    const peak=min(sample,'gapMM')
    const parts={}
    for(const side of ['Left','Right'])for(const part of ['Thigh','Shin','Foot']){
      const name=side+part
      const p=sample.reduce((a,b)=>a.bones[name]<b.bones[name]?a:b)
      const loaded=sample.filter(r=>r.impulse[name]>=cutoffNs)
      parts[name]={mm:p.bones[name],time:p.timeFrame,ns:sum(sample.map(r=>r.impulse[name]??0)),
        first:loaded[0]?.timeFrame,last:loaded.at(-1)?.timeFrame}
    }
    const segments=[]
    for(const r of active){
      if(!segments.length||(r.timeFrame-segments.at(-1)[1])*s.hz/s.fps>1+1e-6)
        segments.push([r.timeFrame,r.timeFrame])
      else segments.at(-1)[1]=r.timeFrame
    }
    const misses=s.impulses.directSeparations.filter(r=>r.timeFrame>=from&&r.timeFrame<=to)
    return {from,to,parts,peak:[peak.timeFrame,peak.bone,peak.gapMM],
      ns:sum(sample.map(total)),loaded:active.length,segments,misses:misses.length,airNs:sum(misses.map(m=>m.impulse))}
  }
  const path=samples.map((f,i)=>{
    const p=f.box,q=ref.samples[i].box
    const angle=Math.abs(dot4(p.rotation,q.rotation)/Math.sqrt(dot4(p.rotation,p.rotation)*dot4(q.rotation,q.rotation)))
    return {t:f.time,mm:1000*len(flat(sub(p.position,q.position))),deg:Math.acos(clamp(angle))*360/Math.PI}
  })
  const knee=raw.frames.slice(left,right+1).map(f=>{
    const leg=f.legs[w.side]
    const prev=raw.frames[f.tick-1]?.legs[w.side]??leg
    return {t:f.tick,driverMM:1000*dist(leg.knee,leg.actualKnee),
      advanceMM:1000*dot(focus.direction,sub(leg.knee,prev.knee))}
  })
  const feet=Object.values(s.soles)
  return {source:raw.source,proof:s.proof,actorAsset:s.actorAsset,samples:bounds.samples,move,knee,plan:take.metadata.loadpulse?.plan.options,
    focus:window(left,right),after:window(right+s.fps/s.hz,tail.start-s.fps/s.hz),terminal:window(tail.start,tail.end),
    referenceTime:rows.find(r=>r.timeFrame===ref.s.sampled.closest.timeFrame).bones[w.side+'Shin'],
    peak:s.sampled.closest,endsMM:rows.at(-1).gapMM,departs:rows.findLast(r=>r.gapMM<=0)?.timeFrame,
    airSteps:s.impulses.directSeparatedSteps,airNs:sum(s.impulses.directSeparations.map(r=>r.impulse)),
    loadedMS:sustain.windows.all.loaded.longestMS,
    strictMS:[0,1,3,5].map(k=>strict[k].longestMS),totalNs:sum(rows.map(total)),
    travelMM:bed.contact.travelXZMM,bedMM:bed.closest.gapMM,peakBox:max(path,'mm'),turn:max(path,'deg'),
    end:path.at(-1),rmsMM:Math.sqrt(sum(path.map(r=>r.mm*r.mm))/path.length),
    minSoleMM:Math.min(...feet.map(f=>f.minGap.mm)),maxStanceMM:Math.max(...feet.map(f=>f.maxSupportGap.mm)),
    driftMM:Math.max(...feet.map(f=>f.maxDrift.mm)),
    crossings:Object.fromEntries(Object.entries(s.crossings).map(([k,v])=>[k,v.length]))}
}
function dot4(a,b){return a.reduce((p,n,i)=>p+n*b[i],0)}
console.log(JSON.stringify(runs.map(report)))
