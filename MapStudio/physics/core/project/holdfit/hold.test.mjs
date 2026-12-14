import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {planHold,previewHold} from './index.mjs'
import {openHoldPreview,reviewHold} from './review.mjs'

const project=resolve(process.env.HOLD_PROJECT)
const job=join(project,'holdfit',process.env.HOLD_JOB)
const mirror=join(project,'holdfit',process.env.HOLD_MIRROR)
const sha=x=>createHash('sha256').update(x).digest('hex')
const file=(dir,k)=>readFileSync(join(dir,k+'.json'))
const binding=JSON.parse(file(job,'binding'))
const sdk=([x,y,z])=>[-x,y,z]
const near=(a,b,eps=1e-6)=>assert.ok(Math.hypot(...a.map((x,j)=>x-b[j]))<eps)

for(const id of ['0','1']) {
  const planBytes=file(job,id+'.plan'),scanBytes=file(job,id+'.scan')
  const raw=()=>JSON.parse(file(join(project,'releaseaudit/review-GEXRmn'),id+'.retreat.evidence'))
  const plan=JSON.parse(planBytes),scan=JSON.parse(scanBytes),slot=binding[id]
  const source=readFileSync(join(project,'retreat/world-1opy8km6',id+'.directorpack'))
  const copy=sha(source)
  const props={copy,prop:plan.prop}
  test(id+'，实采几何从头求解，跨坐标系、反向定位、撤销和运动连续性',async()=>{
    const checked=await openHoldPreview(slot,copy,planBytes,scanBytes)
    const evidence=raw(),positions=scan.rows.map(r=>r.position)
    assert.deepEqual(JSON.parse(JSON.stringify(planHold(evidence,{positions}))),plan)
    assert.deepEqual(evidence,raw())
    const report=checked.review
    assert.deepEqual(report.changed,[9,10,11,12,13,14])
    assert.deepEqual(report.near,[[0,35]])
    assert.deepEqual(report.leave,[36])
    assert.equal(report.intervals,51)
    assert.ok(report.peakOffset.mm<4&&report.motion.offset.step.mm<2.4)
    assert.ok(report.motion.offset.step.mm<report.motion.direct.step.mm)
    assert.ok(report.motion.offset.second.mm<report.motion.direct.second.mm)
    if(id==='1')assert.ok(report.motion.onlyNearest.third.mm>report.motion.before.third.mm)
    for(const k of ['step','second','third'])assert.ok(report.motion.after[k].mm<=report.motion.before[k].mm)
    for(const row of scan.rows.toReversed()) {
      const {tick,position}=row
      const a=checked.at({...props,tick,position})
      near(a,row.candidate)
      near(sdk(a),checked.at({...props,tick,position:sdk(position),space:'unity'}),1e-12)
      if(!report.changed.includes(tick)) {
        assert.deepEqual(a,position)
        assert.equal(row.geometry,evidence.rows[tick].geometry)
      } else {
        assert.ok(row.skinAfter<1.5&&row.skinAfter>.34)
        assert.ok(row.guideAfter<row.guideBefore&&row.padAfter<row.padBefore)
        assert.throws(()=>checked.at({...props,tick,position:a}))
      }
    }
    assert.equal(sha(file(job,id+'.report')),slot.report)
    assert.deepEqual(scan,JSON.parse(scanBytes))
    const digits=JSON.parse(file(job,id+'.digits'))
    assert.equal(digits.candidate,slot.candidate)
    assert.deepEqual(digits.rows.map(r=>r.tick),report.changed)
    for(const r of digits.rows) {
      assert.ok(r.parts.length===6&&r.parts.every(d=>d.afterMm>0))
      assert.ok(r.parts.find(d=>d.group===2).afterMm>10)
    }
  })
  test(id+'，真实网格镜像、演员换位后重新扫掠',()=>{
    const result=JSON.parse(file(mirror,id+'.result'))
    const transformed=JSON.parse(file(mirror,id+'.mirror'))
    assert.equal(result.original,plan.vertices)
    assert.equal(result.copy,copy)
    assert.equal(result.flags,0)
    assert.equal(result.rows.length,52)
    assert.ok(result.maxErrorMm<.001)
    assert.ok(transformed.synthetic&&result.synthetic)
    assert.ok(transformed.errorMm<1e-7)
    for(const row of transformed.rows)near(row.delta,sdk(plan.frames[row.tick].delta),1e-10)
  })
  test(id+'，拒绝过大修正、旧工程、跨帧复用、未决扫掠和篡改的数据',async()=>{
    const positions=scan.rows.map(r=>r.position)
    assert.throws(()=>planHold(raw(),{positions,maxOffsetMm:1}))
    assert.throws(()=>planHold(raw(),{positions:positions.slice(1)}))
    assert.throws(()=>previewHold(plan,{...props,tick:12,position:positions[13]}))
    assert.throws(()=>previewHold(plan,{...props,prop:'another',tick:12,position:positions[12]}))
    const other=binding[id==='0'?'1':'0']
    await assert.rejects(openHoldPreview(slot,other.copy,planBytes,scanBytes))
    const altered=Buffer.from(planBytes)
    altered[79]^=1
    await assert.rejects(openHoldPreview(slot,copy,altered,scanBytes))
    const bad=structuredClone(scan)
    bad.intervals[10].flags=1
    assert.throws(()=>reviewHold(plan,bad))
    const invalid=structuredClone(scan)
    invalid.rows[12].candidate[1]+=.001
    assert.throws(()=>reviewHold(plan,invalid))
    await assert.rejects(openHoldPreview(slot,copy,planBytes,Buffer.from(JSON.stringify(invalid))))
    const missing=structuredClone(scan)
    delete missing.intervals[12].thresholds
    assert.throws(()=>reviewHold(plan,missing))
  })
}
