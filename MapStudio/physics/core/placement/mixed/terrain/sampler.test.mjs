import test from 'node:test'
import assert from 'node:assert/strict'
import {createFloorSampler} from './index.mjs'
const body=(id,y)=>({id,geometry:'g',collision:'floor',position:[2,y,3],rotation:[0,0,0,1],
  scale:[1,1,1],surfaces:[{id:id+'/top',role:'floor',primitive:0,material:1}]})
function query(bodies,ids){
  const frame={bodies,channels:{scene:{revision:'test'}}}
  const mesh={hash:'g',min:[0,0,0],max:[1,.2,1],
    primitives:[{positions:[0,0,0,0,0,1,1,.2,0],indices:[0,1,2]}]}
  const scene={bodies,coordinates:'RH_Y_UP_METRES_XYZW',revision:'test',meshes:{g:mesh}}
  return createFloorSampler(scene,{frame,ids})
}
const p=[2.5,.2,3.1]
test('斜坡世界高度和面法线',()=>{
  const hit=query([body('a',0)])(p)
  assert.ok(hit.valid)
  assert.ok(Math.abs(hit.gapY-.1)<1e-9)
  assert.ok(Math.abs(hit.normal[0]+.2/Math.sqrt(1.04))<1e-9)
  assert.deepEqual(hit.point.map(v=>+v.toFixed(3)),[2.5,.1,3.1])
})
test('多层取最近上表面，同高重叠忽略',()=>{
  const a=body('a',0),b=body('b',.2)
  assert.equal(query([a,b])(p).body,'b')
  assert.equal(query([a,b],['a'])(p).body,'a')
  assert.equal(query([a,body('other',0)])(p).reason,'ambiguous-floor')
})
test('缺失身份和越界不回填默认平面',()=>{
  const a=body('a',0)
  assert.equal(query([a],['unknown'])(p).reason,'unknown-identity')
  assert.equal(query([a])([0,0,0]).reason,'no-floor')
  a.surfaces[0].id=null
  assert.equal(query([a])(p).reason,'unknown-identity')
})
