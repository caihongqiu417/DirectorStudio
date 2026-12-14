import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {readPack,sha} from '../pack.mjs'
import {previewRetreat,reviewedRetreatCopy,undoRetreat} from './retreat.mjs'

const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const read=(dir,file)=>readFile(join(root,'retreat',dir,file))
const json=async(dir,file)=>JSON.parse(await read(dir,file))
const audited='audit-8xd6thc9',copies='copy-1jturM'
const available=existsSync(join(root,'retreat',audited,'report.json'))
if(!available)test.skip('本地导演作品缺失，跳过实测重放',()=>{})
if(available)for(const [k,ref] of [['0','copy-EfARAE'],['1','copy-f5VPzp']]){
  const original=await readFile(join(root,'handle',ref,k+'.directorpack'))
  const {doc}=await readPack(original)
  const plan=(await json(copies,'report.json'))[k]
  const report=await json(audited,k+'.json')
  test(k+' 仅在接收者增加三条原生键，可按核验记录重建与撤销',async()=>{
    const baseline=structuredClone(doc)
    const after=previewRetreat(doc,plan.edit)
    assert.deepEqual(doc,baseline)
    assert.equal(plan.edit.keys.length,3)
    baseline.actors.find(a=>a.id===plan.edit.actor).poses.push(...plan.edit.keys)
    assert.deepEqual(after,baseline)
    const exact=await reviewedRetreatCopy(original,plan,report)
    assert.deepEqual(await read(copies,k+'.directorpack'),Buffer.from(exact))
    assert.deepEqual((await readPack(exact)).doc,after)
    assert.deepEqual(Buffer.from(await undoRetreat(exact,original,plan)),original)
    await assert.rejects(undoRetreat(original,original,plan))
  })
  test(k+' 拒绝越过交接、末次持有、错误演员、不同包和审计后修改',async()=>{
    const cue=doc.handoffs[0]
    for(const change of [e=>e.keys[0].start=cue.frame-1,e=>e.actor=cue.giver,
      e=>e.keys[0].fadeOut=cue.carryEnd,e=>e.side=cue.giverHand,e=>e.keys[0].joints[0].joint='Head']){
      const edit=structuredClone(plan.edit)
      change(edit)
      assert.throws(()=>previewRetreat(doc,edit))
    }
    await assert.rejects(reviewedRetreatCopy(original,plan,{...report,flags:[29]}))
    await assert.rejects(reviewedRetreatCopy(await read(copies,k+'.directorpack'),plan,report))
    const changed=structuredClone(plan)
    changed.edit.keys[0].joints[0].degrees.z+=.25
    await assert.rejects(reviewedRetreatCopy(original,changed,report))
  })
  test(k+' 逐帧腕弯和两种腕转低于普通版，交接、离手、给方与道具不变',async()=>{
    const index=report.receiverIndex
    assert(report.rewind&&report.clear&&report.giverAndPropExact)
    assert.equal(report.rows.length,report.frames)
    assert.equal(report.states,await sha(await read(report.mesh,k+'.states.json')))
    assert.equal(report.sweep,await sha(await read(report.mesh,k+'.sweep.json')))
    const sweep=await json(report.mesh,k+'.sweep.json')
    assert.equal(sweep.length,report.frames-1)
    assert(sweep.every((r,i)=>r.tick===i&&!r.rows.length))
    assert(report.changed.every(t=>t>doc.handoffs[0].frame&&t<doc.handoffs[0].carryEnd-1))
    assert(report.maxOtherWristShiftMm>0&&report.maxOtherWristShiftMm<16)
    for(const t of report.subset)for(const field of ['bend','relative','world']){
      const row=report.rows[t]
      assert(row.after[index][field]<row.ordinary[index][field])
    }
    const rejected=(await json(audited,'rejected.json'))[k]
    assert(Math.max(...rejected.steps.map(x=>x.relative))>Math.max(...report.rows.map(r=>r.after[index].relative)))
  })
  test(k+' 全身复采与审计逐字节相同，SDK 坐标及手指缺失记录可追溯',async()=>{
    const world='world-1opy8km6'
    const info=(await json(world,'verified.json')).find(r=>r.label===k)
    assert.equal(info.copy,plan.copy)
    assert.equal(info.states,report.states)
    for(const type of ['states','world','actors','digits'])
      assert.equal(await sha(await read(world,k+'.'+type+'.json')),info[type])
    const raw=await json(world,k+'.world.json')
    assert.equal(raw.checkedReverse,report.frames)
    assert.equal(raw.frames.length,info.reverse)
    const native=await json(world,k+'.actors.json')
    assert.equal(native.copy,plan.copy)
    for(const [t,f] of raw.frames.entries()){
      for(const a of f.actors){
        const actor=native.frames[t].actors.find(r=>r.id===a.id)
        assert.equal(a.joints.length,info.rig[a.id])
        for(const joint of a.joints){
          const v=joint.position
          assert.deepEqual(actor.joints[joint.name],[-v.x,v.y,v.z])
        }
      }
    }
    const drift=await json('body-_g3fss0s',k+'.json')
    assert.equal(drift.copy,plan.copy)
    assert(drift.giverIdentical&&drift.peaks.LeftFoot.shiftMm.value>0)
  })
}
