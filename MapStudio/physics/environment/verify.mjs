// Cross-check recorded edits against world-space field samples, independent of the camera.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createReadStream,readFileSync,writeFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {join} from 'node:path'
const file=name=>join(process.env.MAP_DIST,name)
const json=name=>JSON.parse(readFileSync(file(name+'.json'),'utf8'))
const a=json('original'), b=json('bypass'), undo=json('undo')
assert.deepEqual(a,undo)
const shift=b.cast[0].lane-a.cast[0].lane
assert.ok(shift>0)
b.cast[0].lane=a.cast[0].lane
assert.deepEqual(a,b)

async function inspect(name) {
  const hash=createHash('sha256'), report=json(name+'.report')
  const records=createInterface({input:createReadStream(file(name+'.ndjson')),crlfDelay:Infinity})
  const wet=[],prints=[],edge=[],support=new Map()
  let n=0,drift=0,maxGap=0
  for await(const line of records) {
    hash.update(line+'\n')
    const {frame,surfaces,edges,contacts}=JSON.parse(line)
    assert.equal(frame.tick,n)
    const J=frame.actors[0].joints
    for(const probe of a.system.probes.filter(p=>p.actor===a.cast[0].id)) {
      const pos=J[probe.joint],gap=pos[1]-probe.radius
      if(gap>1e-6) {support.delete(probe.id);continue}
      maxGap=Math.max(maxGap,Math.abs(gap))
      if(!support.has(probe.id)) support.set(probe.id,pos)
      const old=support.get(probe.id)
      drift=Math.max(drift,Math.hypot(old[0]-pos[0],old[2]-pos[2]))
    }
    if(contacts.some(c=>c.actor&&c.kind==='water')) wet.push(n)
    if(n===150) {
      const g=surfaces.find(g=>g.kind==='soil')
      let w=0,z=0
      g.depression.forEach((value,k)=>{w+=value; z+=value*(g.bounds[1]+Math.floor(k/g.nx)*g.dz)})
      prints.push(z/w)
    }
    edge.push(...edges)
    n++
  }
  const digest=hash.digest('hex')
  assert.equal(digest,report.summary.sha256)
  assert.equal(n,a.frames)
  assert.equal(wet.length,report.summary.actorWaterFrames)
  assert.deepEqual(edge,report.events)
  assert.deepEqual(edge.filter(e=>e.body).map(e=>[e.phase,e.tick]),[['enter',48]])
  const t=report.timeline
  assert.ok(t.slice(48).every(t=>t.immersion>0))
  assert.ok(t[32].grass>.25 && t[96].grass<.001 && t[244].grass>.2)
  assert.ok(t[150].soil>.01 && t[287].soil>0)
  assert.ok(drift<1e-6 && maxGap<1e-6)
  return {digest,wetFrames:wet.length,first:wet[0],last:wet.at(-1),soilCentroidZ:prints[0],
    maxSupportDrift:drift,maxSupportGap:maxGap,peak:report.summary.peak}
}
const original=await inspect('original'), bypass=await inspect('bypass'), restored=await inspect('undo')
assert.deepEqual(original,restored)
assert.ok(original.wetFrames>0 && bypass.wetFrames===0)
assert.ok(Math.abs(bypass.soilCentroidZ-original.soilCentroidZ-shift)<.005)
const report={shift,original,bypass,restored}
writeFileSync(file('verify.json'),JSON.stringify(report,null,2))
console.log(report)
