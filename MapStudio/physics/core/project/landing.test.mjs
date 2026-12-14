import assert from 'node:assert/strict'
import {test} from 'node:test'
import R from '@dimforge/rapier3d-compat'
import {minimum,surfaceLanding} from './landing/surface.mjs'

await R.init()
function seed(){
  const prop={id:'a',mode:'dynamic',mass:2,shapes:[{type:'box',size:[2,1,3]}]}
  const floor={id:'b',ground:true,position:[0,2,0],mode:'fixed',shape:{type:'box',size:[12,.5,12]}}
  const p={indices:[0,1,2,1,2,3,0,1,3,0,2,3],positions:[0,0,0,1,0,0,0,1,0,0,0,1]}
  const scene={bodies:[{id:'a',geometry:'tet',scale:[2,1,3]}],meshes:{tet:{primitives:[p]}}}
  return {fps:30,systems:{rigid:{releaseBody:'a',firstFree:2,bodies:[prop,floor]},scene:{scene}}}
}

test('从空白插入四面体，转动后用实际顶点量离台高度，质心跟随非均匀缩放',()=>{
  const source=seed(),before=structuredClone(source)
  const result=surfaceLanding(source,R,{hull:'exact',hz:360})
  assert.deepEqual(source,before)
  const {points,project,floorY}=result
  const rigid=project.systems.rigid
  assert.equal(rigid.hz,360)
  assert.equal(rigid.hullMesh,'tet')
  assert.equal(floorY,2.25)
  assert.equal(points.length,4)
  assert.equal(minimum(points,[0,2.5,0],[0,0,0,1],floorY),250)
  const q=Math.SQRT1_2
  assert(Math.abs(minimum(points,[0,4.25,0],[0,0,-q,q],floorY))<1e-6)
  const center=rigid.bodies[0].shapes[0].offset
  assert(Math.hypot(...center.map((x,i)=>x-[.5,.25,.75][i]))<1e-5)
})

test('场景不符、缩放非法或步长非法时中止预览',()=>{
  const source=seed()
  assert.throws(()=>surfaceLanding(source,R,{hz:29}),/频率/)
  const body=source.systems.scene.scene.bodies[0]
  body.scale[0]=-1
  assert.throws(()=>surfaceLanding(source,R),/缩放/)
  body.scale[0]=1
  source.systems.rigid.bodies.push({id:'third'})
  assert.throws(()=>surfaceLanding(source,R),/水平/)
})
