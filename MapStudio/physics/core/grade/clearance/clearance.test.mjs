import test from 'node:test'
import assert from 'node:assert/strict'
import {soleVolume} from './sole.mjs'
import {clearance,signature} from './index.mjs'

const ball=(radius,z)=>({type:'sphere',radius,offset:[0,0,z]})
const foot=(id,side)=>({id:side,actor:id,joint:side+'Foot',shapes:[ball(.04,0),ball(.03,.03),ball(.02,.055)],
  recoveryRate:90,mass:1.5,maxTorque:12})
const scene=id=>({format:'cine/take@1',metadata:{grade:{id}},systems:{rigid:{proxies:[
  foot(id,'Left'),foot(id,'Right'),foot('other','Left')]}}})

test('轴向球列按并集积分，重叠和完全包含的部分只算一次',()=>{
  const r=.04,d=.02
  const cap=r-d/2
  const expected=8*Math.PI*r**3/3-2*Math.PI*cap**2*(3*r-cap)/3
  assert.ok(Math.abs(soleVolume([ball(r,0),ball(r,d)])-expected)<1e-12)
  assert.ok(Math.abs(soleVolume([ball(.05,0),ball(.01,.01)])-4*Math.PI*.05**3/3)<1e-12)
  assert.throws(()=>soleVolume([ball(.02,0),ball(.02,.07)]),/重叠/)
  assert.throws(()=>soleVolume([ball(.02,0),{...ball(.02,.01),offset:[.002,0,.01]},ball(.02,.03)]),/重叠/)
})

test('换名并保留其他演员、碰撞球尺寸、质量、力矩与原镜头',async()=>{
  const id='排练演员二'
  const a=scene(id)
  const before=await signature(a)
  const {project:b,previewOnly,diagnostic}=await clearance(a,{id,signature:before,footRate:800,toeMM:.3})
  assert.equal(previewOnly,true)
  assert.equal(await signature(a),before)
  assert.deepEqual(b.systems.rigid.proxies[2],a.systems.rigid.proxies[2])
  for(const [i,v] of diagnostic.shoes.entries()){
    assert.ok(v.after>v.before&&v.after/v.before<1.005)
    const expected=structuredClone(a.systems.rigid.proxies[i])
    expected.shapes.at(-1).offset[2]+=.0003
    expected.recoveryRate=800
    assert.deepEqual(b.systems.rigid.proxies[i],expected)
  }
  await assert.rejects(clearance(b,{id,signature:await signature(b),toeMM:.3}),/原始工程/)
})

test('拒绝空工程、过期摘要、负外扩或过大的偏移',async()=>{
  const id='任意'
  const src=scene(id),sha=await signature(src)
  await assert.rejects(clearance({},{id,signature:await signature({}),toeMM:.3}),/原始工程/)
  await assert.rejects(clearance(src,{id,signature:'old',footRate:800}),/摘要/)
  for(const toeMM of [-.1,1,NaN])
    await assert.rejects(clearance(src,{id,signature:sha,toeMM}),/外扩/)
  await assert.rejects(clearance(src,{id,signature:sha,footRate:0}),/恢复率/)
  assert.equal(await signature(src),sha)
})
