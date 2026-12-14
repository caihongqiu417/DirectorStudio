import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {auditRelease,contactPhases,verifiedAudit,trianglePair} from './index.mjs'

const directory=process.env.RELEASE_REVIEW
const bytes=k=>readFileSync(join(directory,k+'.json'))
const read=k=>JSON.parse(bytes(k))
const bindings=read('binding')
function inputs(label) {
  const binding=bindings[label]
  const raw=bytes(label+'.evidence')
  const between=binding.intervals?bytes(label+'.intervals'):null
  return {binding,raw,between,data:JSON.parse(raw),intervals:between?JSON.parse(between):null}
}

// Change role indices, mirror every observed surface, translate and rename actors.
// These are a test of the classifier, not evidence for a modified package.
function mirror(data,intervals) {
  const permutation=[3,2,1,0,4]
  data.order=['A.L','A.R','B.L','B.R','object']
  function move(x) {
    for(const face of x.witness??[]) {
      face.material='independent'
      face.vertices=face.vertices.map(([x,y,z])=>[2.4-x,y+.33,z-1.9])
    }
  }
  for(const [role,pair] of Object.entries(data.rolePairs)) {
    const [x,y]=pair.map(i=>permutation[i])
    data.rolePairs[role]=[Math.min(x,y),Math.max(x,y)]
    for(const frame of data.rows) {
      const sample=frame.distances[role]
      move(sample)
      if(x>y)sample.witness?.reverse()
    }
  }
  for(const h of data.sweep?.hits??[]) {
    const a=permutation[h.a],b=permutation[h.b]
    move(h.measurement)
    if(a>b)h.measurement.witness.reverse()
    h.a=Math.min(a,b)
    h.b=Math.max(a,b)
  }
  for(const row of intervals?.rows??[]) for(const m of Object.values(row.checks)) {
    for (const q of m.transitions??[]) { move(q.before);move(q.after) }
  }
}

for(const name of Object.keys(bindings)) test(name+'，原生三角对、镜像换位、反向和摘要',async()=>{
  const {binding,data,intervals,raw,between}=inputs(name)
  const current=await verifiedAudit(binding,binding.copy,raw,between)
  assert.equal(createHash('sha256').update(bytes(name+'.summary')).digest('hex'),binding.summary)
  const reverse=auditRelease(data,{intervals,direction:-1})
  for(const key of ['status','totalPairs','holdGaps','firstClear','returns','geometricReturns','timeline'])
    assert.deepEqual(current[key],reverse[key])
  for (const role of ['giver','receiver','hands']) {
    const ascending=current.playback[role].intersect
    assert.deepEqual(reverse.playback[role].intersect,ascending.toReversed().map(([a,b])=>[b,a]))
    assert.deepEqual(reverse.playback[role].frames.map(f=>f.tick),Array.from({length:52},(_,i)=>51-i))
  }
  mirror(data,intervals)
  assert.deepEqual(auditRelease(data,{intervals}),current)
  assert.equal(current.firstClear,36)
  assert.deepEqual(current.returns,[])
  if(name.endsWith('retreat')) {
    assert.deepEqual(current.holdGaps,[[11,13]])
    assert.deepEqual(current.playback.giver.near,[[0,10],[14,35]])
    assert.equal(current.playback.receiver.firstApproach,20)
    assert.equal(current.playback.receiver.firstNear,null)
    assert.equal(current.playback.giver.firstIntersection,null)
    assert.equal(current.collisionStatus,'linearClear')
    assert.deepEqual(current.issues,['holdGap'])
    assert.equal(current.status,'review')
    assert.equal(current.timeline[12].reportedContact,true)
    assert.ok(current.releaseWindow.from>35.48 && current.releaseWindow.to<35.49)
    assert.ok(current.releaseWindow.to-current.releaseWindow.from<=1/4096)
    assert.equal(current.bounded.unresolved.length,0)
  }
  if(name.endsWith('early')) {
    assert.equal(current.status,'blocked')
    assert.equal(current.totalPairs,name.startsWith('0')?175:183)
    assert.equal(current.intervalPairs,null)
    assert.deepEqual(current.playback.giver.intersect,name.startsWith('0')?[[3,8]]:[[6,7]])
    if(name.startsWith('1')) {
      assert.deepEqual(current.playback.receiver.geometricSeparation,[21])
      assert.deepEqual(current.playback.hands.geometricSeparation,[30])
      assert.equal(current.timeline[29].pairs,143)
    }
  }
  if(name==='1.swept') {
    assert.equal(current.totalPairs,0)
    assert.equal(current.status,'blocked')
    assert.equal(current.intervalPairs,5926)
    assert.equal(current.timeline[19].nextPairs,3342)
    assert.equal(current.timeline[28].nextPairs,2584)
  }
})

test('禁止误用无依据的通过结论、改包摘要和错配的区间证据',async()=>{
  const a=inputs('0.retreat'),b=inputs('1.retreat')
  const {binding,raw,between,intervals,data}=a
  await assert.rejects(verifiedAudit(binding,b.binding.copy,raw,between))
  await assert.rejects(verifiedAudit(binding,binding.copy,b.raw,between))
  await assert.rejects(verifiedAudit(binding,binding.copy,raw,b.between))
  await assert.rejects(verifiedAudit(binding,binding.copy,raw))
  const patched=Buffer.from(raw)
  patched[100]^=1
  await assert.rejects(verifiedAudit(binding,binding.copy,patched,between))
  assert.throws(()=>auditRelease(data,{intervals:b.intervals}))
  assert.throws(()=>auditRelease(data,{intervals,leaveMm:5}))
  assert.ok(auditRelease(data).issues.includes('missingIntervals'))
  data.rows[12].distances.giver.mm=0
  assert.throws(()=>auditRelease(data,{intervals}))
  const other=structuredClone(b.data)
  other.rows[1].distances.giver.witness[0].vertices.forEach(v=>v[0]+=0.05)
  assert.throws(()=>auditRelease(other))
  b.data.rows.splice(3,1)
  assert.throws(()=>auditRelease(b.data))
})

test('重排真实面构造收势再碰，按明确的物理分离记录，缺帧时不推断',()=>{
  const {data}=inputs('1.early')
  const m=t=>data.rows[t].distances.giver
  const ordered=[m(48),m(13),m(5),m(6),m(7),m(8),m(12),m(6),m(36)]
  const p=contactPhases(ordered)
  assert.equal(p.firstApproach,1)
  assert.equal(p.firstNear,2)
  assert.equal(p.firstIntersection,3)
  assert.deepEqual(p.geometricSeparation,[5,8])
  assert.deepEqual(p.geometricReturn,[7])
  assert.deepEqual(p.nearReturn,[7])
  const missing=contactPhases([m(6),null,m(12)])
  assert.deepEqual(missing.unknown,[1])
  assert.deepEqual(missing.geometricSeparation,[])
  data.rows[44].distances.giver=m(6)
  assert.deepEqual(auditRelease(data).geometricReturns,[[44,44]])
})

test('三角面对面间隙和严格穿面分别计算，保留近点',()=>{
  const a=[[0,0,0],[1,0,0],[0,1,0]]
  const parallel=a.map(([x,y])=>[x+.1,y+.1,.002])
  const hit=[[.1,.1,-1],[.1,.1,1],[1,1,1]]
  assert.ok(Math.abs(trianglePair(a,parallel).mm-2)<1e-8)
  assert.equal(trianglePair(a,parallel).through,false)
  assert.equal(trianglePair(a,hit).through,true)
  assert.equal(trianglePair(a,hit).mm,0)
  assert.throws(()=>trianglePair(a,[[0,0,NaN]]))
})
