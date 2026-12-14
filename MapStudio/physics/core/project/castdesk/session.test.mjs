import test from 'node:test'
import assert from 'node:assert/strict'
import {digest,review} from './session.mjs'
const original=new Uint8Array([1]),candidate=new Uint8Array([2])
const seal={original:await digest(original),candidate:await digest(candidate)}
const start=()=>review({original,candidate,seal})
const option=state=>({confirm:true,revision:state.revision,candidate:seal.candidate})
test('拒绝错件、失效确认、换原件和取消后的另存',async()=>{
  await assert.rejects(review({original,candidate:original,seal}))
  const edit=await start()
  assert.throws(()=>edit.exportCopy())
  const first=option(edit.preview())
  edit.cancel()
  assert.throws(()=>edit.exportCopy())
  const second=option(edit.preview())
  await assert.rejects(edit.confirm(first,original))
  await assert.rejects(edit.confirm(second,candidate))
  await assert.rejects(edit.confirm({...second,confirm:false},original))
  await assert.rejects(edit.confirm({...second,candidate:seal.original},original))
  const pending=edit.confirm(second,original)
  edit.cancel()
  await assert.rejects(pending)
})
test('同一确认只消费一次，撤销和重做逐字节一致',async()=>{
  const edit=await start(),choice=option(edit.preview())
  const results=await Promise.allSettled([edit.confirm(choice,original),edit.confirm(choice,original)])
  assert.equal(results.filter(a=>a.status==='fulfilled').length,1)
  assert.deepEqual(edit.exportCopy(),candidate)
  edit.exportCopy()[0]=4
  edit.undo()
  assert.deepEqual(edit.exportCopy(),original)
  edit.redo()
  assert.deepEqual(edit.exportCopy(),candidate)
})
