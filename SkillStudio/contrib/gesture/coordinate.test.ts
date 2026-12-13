import assert from 'node:assert/strict'
import test from 'node:test'
import {lens} from './camera'
import {edit} from './index'
import {emptyProject,createSkill,pt} from '../../sdk/document'
test('透视投影旋转及尺寸变化保持世界坐标',()=>{
 for(const angle of [0,.7,2.2,Math.PI])for(const [w,h] of [[320,480],[960,540]]){
  const cam=lens(w,h,angle)
  for(const x of [-2,0,3])for(const z of [-2,0,3]){
   const p=pt(x,z),q=cam.unprojectGround(cam.projectPoint(p)!)!
   assert.ok(Math.hypot(q.x-x,q.z-z)<1e-9)
  }
 }
})
test('世界弯曲方向、影响半径和锁定',()=>{
 const p=emptyProject();p.skills=[createSkill('测试','a')]
 const a=pt(-2,0),b=pt(2,0),m=pt(0,-1)
 assert.equal(edit(p,'a','bend',m,a,b,b).skills[0].bend,1)
 assert.equal(edit(p,'a','area',pt(2,3),a,b,b).skills[0].area,3)
 p.locks.push({id:'a',part:'trail'});assert.throws(()=>edit(p,'a','bend',m,a,b,b))
})
