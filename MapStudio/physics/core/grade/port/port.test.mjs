import test from 'node:test'
import assert from 'node:assert/strict'
import {excerpt,stageWalk} from './index.mjs'

function source(){
  return {hash:'source',primitives:[
    {positions:[-4,1,-4, -4,2,-3, -3,3,-4, -2,.5,0, 1,0,3, 3,1,-2],indices:[0,1,2,5,4,3]},
    {positions:[1,2,1, 1,4,3, 3,6,1],indices:[0,1,2]}]}
}

test('跨区三角面保留原顶点、绕序和面号，边界点计入',()=>{
  const mesh=source(),old=structuredClone(mesh)
  const region=excerpt(mesh,[0,0,1,1],7)
  assert.equal(region.source,mesh.hash)
  assert.deepEqual(region.sourceFaces,[[0,1],[1,0]])
  assert.equal(region.triangles,2)
  assert.deepEqual(region.primitives,[{positions:[3,1,-2,1,0,3,-2,.5,0,1,2,1,1,4,3,3,6,1],
    indices:[0,1,2,3,4,5],material:7}])
  assert.equal(excerpt(mesh,[0,0,1,1],7).hash,region.hash)
  region.primitives[0].positions[0]=100
  assert.deepEqual(mesh,old)
})

test('换到另一块地读取对应的原面，空区不造地面',()=>{
  const mesh=source()
  assert.deepEqual(excerpt(mesh,[-4,-4,-3,-3],1).sourceFaces,[[0,0]])
  assert.equal(excerpt(mesh,[7,8,9,10],1),null)
})

test('拒绝未换算的坐标和不一致的作品帧率',()=>{
  for(const [coordinates,fps] of [['Z_UP_CM',24],['RH_Y_UP_METRES_XYZW',30]]){
    assert.throws(()=>stageWalk({coordinates,fps},{},{fps:24}),/坐标和采样率/)
  }
})
