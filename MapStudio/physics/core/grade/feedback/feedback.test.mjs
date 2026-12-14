import {test} from 'node:test'
import assert from 'node:assert/strict'
import {feedbackPreview} from './index.mjs'

function source(id){
  const proxies=[{actor:'other',joint:'RightFoot',maxTorque:12}]
  for(const side of ['Right','Left']){
    proxies.push({actor:id,joint:side+'Foot',shapes:[{type:'sphere'},{type:'sphere'}],mass:1.5})
    proxies.push({actor:id,joint:side+'Shin',end:side+'Foot',shapes:[{type:'capsule'}],maxForce:240})
  }
  return {format:'cine/take@1',frames:[{actors:[{id}]}],systems:{rigid:{hz:192,proxies}}}
}

test('换名后只调整指定演员，每腿保留自定总力矩',()=>{
  const id='换角',take=source(id)
  take.systems.rigid.proxies[2].maxTorque=15
  const old=structuredClone(take)
  const {project,diagnostics}=feedbackPreview(take,{id})
  assert.deepEqual(take,old)
  assert.deepEqual(project.frames,take.frames)
  assert.deepEqual(project.systems.rigid.proxies[0],take.systems.rigid.proxies[0])
  assert.equal(project.systems.rigid.proxies[2].maxForce,240)
  assert.deepEqual(diagnostics[0].after,[28,12])
  for(const {before,after} of diagnostics)assert.equal(before[0]+before[1],after[0]+after[1])
  assert.deepEqual(feedbackPreview(project,{id}).project,project)
})

test('缺少复合脚掌或非法预算不覆盖原版',()=>{
  const id='caster',take=source(id)
  assert.throws(()=>feedbackPreview(take,{id,shinShare:1}),/份额/)
  assert.throws(()=>feedbackPreview(take,{id,shinRate:0}),/恢复/)
  assert.throws(()=>feedbackPreview(take,{id:'other'}),/唯一/)
  delete take.systems.rigid.proxies[1].shapes
  assert.throws(()=>feedbackPreview(take,{id}),/复合/)
})
