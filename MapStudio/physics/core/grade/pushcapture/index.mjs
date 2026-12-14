import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {sha,bytesOf} from '../../project/pack.mjs'
import {compare} from '../guardui/compare.mjs'

const ui='grade/guard-ui28/'
const reference='grade/portguard/run-89PjCr/'

// This loader is for a recorded workbench test. It does not promote an SDK
// proposal, a rejected route or an unconfirmed preview to an editorial choice.
export async function loadGuardPair(home){
  const files={}
  async function read(file,expected){
    const bytes=await readFile(join(home,file))
    const digest=await sha(bytes)
    if(expected)assert.equal(digest,expected,'文件摘要与试拍记录不符 '+file)
    files[file]=digest
    return {file,digest,take:JSON.parse(bytes)}
  }
  const {take:result}=await read(ui+'result.json')
  assert.deepEqual(result.errors,[],'试拍记录存在错误')
  assert.equal(result.clips.length,1)
  const [clip]=result.clips
  for(const key of ['auto','interrupted','undo','redo','reopen','repeat'])
    assert.equal(clip[key],true,'缺少工作台复核 '+key)
  for(const key of ['before','after','sdk'])assert.match(clip[key],/^[0-9a-f]{64}$/)
  assert.notEqual(clip.before,clip.after,'原版与确认版未发生编辑')
  const {take:report}=await read(reference+'report.json')
  assert.equal(report.signature,clip.before)
  assert.equal(report.candidate,clip.sdk)
  const original=await read(reference+'original.take.json',clip.before)
  const sdk=await read(reference+'confirmed.take.json',clip.sdk)
  const before=await read(ui+'unchanged.take.json',clip.before)
  const after=await read(ui+'approved.take.json',clip.after)
  for(const file of ['interrupted','undo'])await read(ui+file+'.take.json',clip.before)
  for(const file of ['redo','reopen','repeat'])await read(ui+file+'.take.json',clip.after)
  for(const item of [before,after,sdk])assert.equal(await sha(bytesOf(item.take)),item.digest)
  // Existing browser/Node comparison permits tiny differences only in the
  // derived scalar diagnostics. Actor and scene inputs must match exactly.
  compare(after.take,sdk.take)
  const {take:edit}=await read(ui+'proof.json')
  assert.deepEqual(edit,after.take.metadata.portGuard,'工作台编辑凭证不符')
  assert.equal(edit.previous,before.digest)
  assert.deepEqual(edit.offset,report.offset)
  const a=before.take,b=after.take
  assert.equal(a.format,'cine/take@1')
  assert.equal(b.format,a.format)
  assert.equal(a.fps,b.fps)
  assert.equal(a.frames.length,b.frames.length)
  assert.ok(a.frames.length>0)
  for(const key of ['systems','bodies','dynamicIds'])assert.deepEqual(a[key],b[key],'已改变原物件或物理系统')
  assert.deepEqual(a.metadata.port,b.metadata.port)
  assert.equal(edit.id,a.metadata.port.extras.actor)
  assert.equal(edit.boxId,a.metadata.port.extras.crate)
  assert.ok(edit.offset.length===3&&edit.offset.every(Number.isFinite)&&edit.offset[1]===0)
  let maxHorizontalError=0,maxHeightChange=0
  for(const [t,f] of a.frames.entries()){
    const g=b.frames[t]
    assert.deepEqual(f.events,g.events,'手排事件发生变化')
    const pelvis=frame=>frame.actors.find(actor=>actor.id===edit.id).joints.Pelvis
    const p=pelvis(f),q=pelvis(g)
    maxHorizontalError=Math.max(maxHorizontalError,...[0,2].map(i=>Math.abs(q[i]-p[i]-edit.offset[i])))
    maxHeightChange=Math.max(maxHeightChange,Math.abs(q[1]-p[1]))
  }
  assert.ok(maxHorizontalError<1e-8&&Number.isFinite(maxHeightChange),'演员实际走位与编辑凭证不符')
  const proof={...edit,kind:'workbench-test',unit:'m',fps:a.fps,duration:a.frames.length,
    original:original.file,approved:after.file,sdk:sdk.file,files,maxHorizontalError,maxHeightChange}
  return {before,after,proof}
}
