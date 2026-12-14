import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {loadGuardPair} from './index.mjs'

async function rejectIncomplete(clip,pattern){
  const home=await mkdtemp(join(tmpdir(),'capture-test-'))
  const dir=join(home,'grade','guard-ui28')
  await mkdir(dir,{recursive:true})
  await writeFile(join(dir,'result.json'),JSON.stringify({clips:[clip],errors:[]}),{flag:'wx'})
  await assert.rejects(loadGuardPair(home),pattern)
}

test('仅预览且没有重开凭证时拒绝作为确认版',async()=>{
  await rejectIncomplete({auto:true,interrupted:true,undo:true,redo:true,reopen:false},/缺少工作台复核 reopen/)
})

test('相同摘要无法作为两版编辑证据',async()=>{
  const hash='0'.repeat(64)
  await rejectIncomplete({auto:true,interrupted:true,undo:true,redo:true,reopen:true,repeat:true,
    before:hash,after:hash,sdk:hash},/未发生编辑/)
})

if(process.env.PUSH_CAPTURE_HOME)test('真实原版和工作台试拍确认副本与撤重、重开、重复试算一致',async()=>{
  const {before,after,proof}=await loadGuardPair(process.env.PUSH_CAPTURE_HOME)
  assert.equal(proof.kind,'workbench-test')
  assert.equal(before.digest,proof.files[proof.original])
  assert.equal(after.digest,proof.files[proof.approved])
  assert.notEqual(proof.files[proof.sdk],after.digest)
  assert.deepEqual(proof.offset,[.08,0,0])
  assert.equal(proof.duration,124)
  assert.equal(proof.before.hits,17)
  assert.equal(proof.after.hits,2)
})
