import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {Euler,Quaternion} from 'three'
import {readPack,sha} from '../pack.mjs'
import {previewAngle,balanceAngle,reviewedAngleCopy,undoAngle} from './rotation.mjs'

const base=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const area=join(base,'handle')
const bytes=(name,file)=>readFile(join(area,name,file))
const json=async(name,file)=>JSON.parse(await bytes(name,file))
const evidence=[['0','copy-EfARAE','audit-qw1otwbf'],['1','copy-f5VPzp','audit-yl7h4_mg']]
for(const [id,folder,audit] of evidence){
  const source=await readFile(join(base,'landing/player-IRtCEI',id+'-landing.directorpack'))
  const plan=(await json(folder,'report.json'))[id]
  const record=await json(audit,id+'.json')
  const original=await readPack(source)
  const doc=original.doc
  const idx=doc.props.findIndex(p=>p.id===plan.edit.propId)
  const cue=doc.handoffs.find(c=>c.id===plan.edit.cueId)
  test(id+' 原生可编辑改动可重开和字节级撤销',async()=>{
    const before=structuredClone(doc)
    const next=previewAngle(doc,plan.edit)
    assert.deepEqual(doc,before)
    const expected=structuredClone(doc)
    expected.props[idx].rotation=plan.edit.rotation
    expected.actors.find(a=>a.id===cue.giver).poses.push(...plan.edit.poses??[])
    expected.actors.find(a=>a.id===cue.receiver).poses.push(...plan.edit.receiver??[])
    assert.deepEqual(next,expected)
    const out=await reviewedAngleCopy(source,plan,record)
    const again=await readPack(out)
    assert.deepEqual(again.doc,next)
    assert.deepEqual(Buffer.from(out),await bytes(folder,id+'.directorpack'))
    assert.deepEqual(Buffer.from(await undoAngle(out,source,plan)),source)
    await assert.rejects(undoAngle(source,source,plan))
    for(const [name,checksum] of original.hashes)if(name!=='project.director')
      assert.equal(again.hashes.get(name),checksum)
  })
  test(id+' 拒绝混用其他包、带相交的试验或核验后改动',async()=>{
    const failed=await json('audit-gp5c_n_f',id+'.json')
    const wrong=(await json('copy-MfEBMY','report.json'))[id]
    assert(!failed.clear&&failed.flags.length>0)
    await assert.rejects(reviewedAngleCopy(source,wrong,failed))
    await assert.rejects(reviewedAngleCopy(source,plan,failed))
    const altered=structuredClone(plan)
    altered.edit.rotation.y-=1
    await assert.rejects(reviewedAngleCopy(source,altered,record))
    assert.throws(()=>previewAngle(doc,{...plan.edit,propId:'other'}))
    const changed=structuredClone(doc)
    changed.props[idx].physics.enabled=true
    assert.throws(()=>previewAngle(changed,plan.edit))
  })
  test(id+' 实测四手扫掠、道具落地和双演员腕弯变化',async()=>{
    const meta=(await json(record.mesh,'run.json')).sources[id]
    assert.equal(await sha(await bytes(record.mesh,id+'.states.json')),meta.states)
    assert.equal(meta.copy,plan.copy)
    assert.equal(record.copy,plan.copy)
    assert.equal(record.intervals,doc.duration-1)
    assert.equal(record.rows.length,doc.duration)
    assert(record.clear&&record.geometryAfterReleaseExact&&!record.flags.length)
    const t=record.rows[cue.frame]
    assert(t.after[0].bend<t.before[0].bend)
    assert(t.after[3].bend>t.before[3].bend)
    assert(t.after[0].skinMm<1)
    assert(record.rows[cue.carryEnd-1].shift<.001)
    assert(record.rows[cue.carryEnd-1].turn<.001)
    assert(record.rows.slice(cue.carryEnd).every(r=>!r.shift&&!r.turn))
    assert(record.rows.every(r=>r.after.length===4&&r.before.length===4))
  })
  test(id+' 可替换的采样回调能收敛，无法保持离手姿态时拒用',async()=>{
    const trial={cueId:cue.id,axis:{x:0,y:1,z:0},angle:20}
    const run=(d,tick)=>{
      assert.equal(tick,cue.carryEnd-1)
      const {x,y,z}=d.props[idx].rotation
      const q=new Quaternion().setFromEuler(new Euler(x*Math.PI/180,y*Math.PI/180,z*Math.PI/180,'YXZ'))
      return {rotation:q,position:{x:0,y:1,z:2}}
    }
    const result=await balanceAngle(doc,trial,run)
    assert(result.driftDeg<.001&&result.passes>=2)
    let calls=0
    await assert.rejects(balanceAngle(doc,trial,(d,t)=>{
      const p=run(d,t)
      p.position.x=calls++>0?1:0
      return p
    }))
  })
}
test('肩腕键不得跨交接、改错手或覆盖旧键',async()=>{
  const {doc}=await readPack(await readFile(join(base,'landing/player-IRtCEI/1-landing.directorpack')))
  const {edit}=(await json('copy-f5VPzp','report.json'))[1]
  for(const f of [k=>k.start++,k=>k.joints[0].joint='RightHand',k=>k.id=doc.actors[0].poses[0].id]){
    const x=structuredClone(edit)
    f(x.receiver[0])
    assert.throws(()=>previewAngle(doc,x))
  }
})
