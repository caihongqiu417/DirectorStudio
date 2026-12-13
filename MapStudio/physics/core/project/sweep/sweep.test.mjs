import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {readPack,sha} from '../pack.mjs'
import {undoCopy} from '../early/candidate.mjs'
import {sweepRows} from './rows.mjs'
import {compact,verify} from './run.mjs'
import {sweepPreview,proposedBytes} from './candidate.mjs'
import {sweepPreview as previewPose} from './pose.mjs'

const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const checked=process.env.SWEEP_CHECK??'check-pcpicJ'
const passed=process.env.SWEEP_PASS??'pass-NYlgwC'
assert(/^check-[\w-]+$/.test(checked)&&/^pass-[\w-]+$/.test(passed))
const path=(dir,key)=>join(root,'sweep',dir,key)
const load=async(dir,name)=>JSON.parse(await readFile(path(dir,name+'.json'),'utf8'))
const {candidate,readback}=await load(passed,'1.audit')
assert(/^candidate-[\w-]+$/.test(candidate)&&/^reopen-[\w-]+$/.test(readback))
const plan=await load(candidate,'1.plan')
const original=await readFile(join(root,'review08','1-avoid.directorpack'))
const candidateFile=path(candidate,'1.directorpack')
const doc=(await readPack(original)).doc
const label='early1'

for(const i of [0,1])test('实采包与发布包、整帧及帧间计数一致 '+i,async()=>{
  const meta=await load(checked,i+'.audit')
  assert(/^[\w-]+$/.test(meta.folder))
  const capture=join(root,'early',meta.folder,'early'+i+'-after.directorpack')
  const src=join(root,'review08',i+'-avoid.directorpack')
  const {copy,player,doc}=await verify(src,capture)
  assert.equal(player,meta.player)
  const record=await load(checked,i)
  const rows=sweepRows(record,copy,doc.fps,doc.duration)
  assert(rows.every(r=>!r.pairs&&!r.handPairs&&!r.uncertain))
  assert.deepEqual(rows.filter(r=>r.nextPairs||r.nextHandPairs).map(r=>[r.tick,r.nextPairs,r.nextHandPairs]),
    i===0?[]:[[19,3342,0],[28,0,2584]])
  await assert.rejects(verify(src,join(root,'review08',i+'-undo.directorpack')))
})

test('整帧、帧间、未决和最后一帧分别统计',()=>{
  const row={a:0,b:4,start:0,end:1,between:-1,t:0,left:'手',right:'物件'}
  const data=compact([{tick:0,rows:[row]}],['a','b','c','d','prop'],'a'.repeat(64),30,2)
  assert.equal(data.rows[0].uncertain,1)
  assert.equal(data.rows[1].pairs,1)
  assert.equal(data.rows[1].nextPairs,0)
  assert(!data.events.length)
})

test('拒绝工程改变、错帧率、截断和错误事件计数',async()=>{
  const data=await load(checked,1)
  assert.throws(()=>sweepRows(data,plan.copy,24,52))
  assert.throws(()=>sweepRows(data,plan.source,25,52))
  assert.throws(()=>sweepRows({...data,rows:data.rows.slice(1)},plan.source,24,52))
  data.events[0].count++
  assert.throws(()=>sweepRows(data,plan.source,24,52))
})

test('预览、确认、重开、倒序检查和逐字节撤销',async()=>{
  assert.equal(sweepPreview,previewPose)
  const before=structuredClone(doc)
  const copy=await proposedBytes(original,plan)
  assert.deepEqual(Buffer.from(copy),await readFile(candidateFile))
  assert.equal(await sha(copy),plan.copy)
  const opened=await readPack(copy)
  assert.deepEqual(doc,before)
  assert.deepEqual(sweepPreview(doc,plan.edits),opened.doc)
  assert.deepEqual(opened.doc.props,doc.props)
  assert.deepEqual(opened.doc.handoffs,doc.handoffs)
  assert.deepEqual(Buffer.from(await undoCopy(copy,original,plan)),original)
  await assert.rejects(proposedBytes(copy,plan))
  await assert.rejects(undoCopy(original,original,plan))
  const actual=await verify(candidateFile,path(readback,label+'.directorpack'))
  assert.equal(actual.player,plan.copy)
  const measured=await load(readback,'run')
  assert(measured.nullGfx&&measured.rewindChecked)
  const rows=sweepRows(await load(passed,1),actual.copy,doc.fps,doc.duration)
  assert(rows.every(r=>!(r.pairs||r.handPairs||r.nextPairs||r.nextHandPairs||r.uncertain)))
})

test('拒绝冲突键、改给方、越过交接或松手',()=>{
  const [a,b]=plan.edits
  const other=structuredClone(a)
  other.key.id='a'.repeat(32)
  for(const edits of [[a,other],[{...a,actor:doc.handoffs[0].giver}],
    [{...a,key:{...a.key,start:doc.handoffs[0].frame}}],
    [{...b,key:{...b.key,hold:100}}],[]])
    assert.throws(()=>sweepPreview(doc,edits))
})
