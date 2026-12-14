import test from 'node:test'
import assert from 'node:assert/strict'
import {signature,previewSidestep} from './index.mjs'

test('走位前核验原作签名',async()=>{
  const t={title:'原始版本'}
  const options={id:'actor',offset:[.09,0,0],signature:await signature(t)}
  t.title='已修改'
  await assert.rejects(previewSidestep(t,options),/摘要不符/)
})

test('拒绝竖直抬脚、无效数字和重复预览',async()=>{
  const id='actor'
  const t={metadata:{grade:{id},levelWalk:{},sidestep:{status:'preview'}}}
  const sig=await signature(t)
  for(const offset of [[1,1,0],[NaN,0,0],[0,0]]){
    await assert.rejects(previewSidestep(t,{id,offset,signature:sig}),/水平位移/)
  }
  await assert.rejects(previewSidestep(t,{id,offset:[.1,0,0],signature:sig}),/未调整的贴坡走位/)
  assert.equal(await signature(t),sig)
})
