import {test} from 'node:test'
import assert from 'node:assert/strict'
import {emptyFx,compileFx,reviseFx,sampleFx,applyFxPlan,fxTool} from './index.js'

test('blank → describe → revise selection → reopen → sample',()=>{
  const d=emptyFx()
  const first=reviseFx(d,'三道青色光弧环绕，十二颗金色光点向外散开，紫色光环')
  assert.equal(first.changed.length,3)
  assert.equal(first.unresolved.length,0)
  assert.equal(d.layers.length,0)
  const next=reviseFx(first.document,'改成红色，保留节奏',['l2'])
  assert.deepEqual(next.changed,['l2'])
  assert.equal(next.document.layers[1].material.color,'#ff5266')
  const reopened=compileFx(JSON.parse(JSON.stringify(next.document)))
  const frame=sampleFx(reopened,12)
  assert.equal(frame.commands.length,16)
  assert.deepEqual(frame,sampleFx(compileFx(next.document),12))
  assert.equal(sampleFx(reopened,24).commands.length,0)
  assert.equal(fxTool().name,'revise_fx')
})
test('split shared emitter only for shape changes',()=>{
  const d=reviseFx(emptyFx(),'紫色光环').document
  const copy=applyFxPlan(d,{operations:[{op:'reuse',source:'l1',params:{color:'#ffffff',anchor:'hand'}}],unresolved:[]}).document
  assert.equal(copy.emitters.length,1)
  const e=reviseFx(copy,'改成三道',['l2']).document
  assert.equal(e.emitters.length,2)
  assert.equal(e.emitters[0].count,1)
  assert.equal(e.emitters[1].count,3)
})
