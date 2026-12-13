import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sampleCamera,createSkill,emptyProject,modify,changes} from '../sdk/index.js'
test('两侧机位按最短角度环绕，关键帧精确可回拖，视听锁也保护机位',()=>{
  const focus={x:0,y:1,z:0}
  const keys=[{at:1,focus,eye:{x:0,y:1,z:5}},{at:3,focus,eye:{x:0,y:1,z:-5}}]
  assert.equal(sampleCamera(keys,0),keys[0])
  assert.equal(sampleCamera(keys,3),keys[1])
  const mid=sampleCamera(keys,2)!
  assert.ok(Math.abs(mid.eye.x-5)<1e-6)
  assert.ok(Math.abs(mid.eye.z)<1e-6)
  const a=createSkill(),p={...emptyProject(),skills:[a]}
  assert.throws(()=>modify(p,a.id,{cameraKeys:keys.slice().reverse()}))
  const b=modify(p,a.id,{cameraKeys:keys})
  assert.deepEqual(changes(a,b.skills[0]),['camera'])
  b.locks.push({id:a.id,part:'stage'})
  assert.throws(()=>modify(b,a.id,{cameraKeys:[]}),/锁定/)
})
