import test from 'node:test'
import assert from 'node:assert/strict'
import {fitBed,bedClearance} from './index.mjs'

const slope=(x,z)=>x*.2-z*.1
const options={bounds:[-1,-1,1,1],cell:.26,body:'floor',floor:0,sample:([x,,z])=>({
  valid:true,body:'floor',point:[x,slope(x,z),z],normal:[-.2,1,.1]})}

test('斜坡四角与所有接缝都在原平面',()=>{
  const {shapes,fit}=fitBed(options)
  const gap=bedClearance(shapes)
  for(let x=-1;x<=1;x+=fit.dx/2)for(let z=-1;z<=1;z+=fit.dz/2)
    assert.ok(Math.abs(gap([x,slope(x,z),z],0))<1e-12)
})
test('水平面球心偏移与半径按米计算',()=>{
  const gap=bedClearance([{offset:[0,-.5,0],size:[2,1,2]}])
  assert.ok(Math.abs(gap([0,.030,0],.045)+.015)<1e-12)
  assert.ok(Math.abs(gap([0,.020,0],.020))<1e-12)
  assert.ok(Math.abs(gap([1.1,0,0],.020)-.08)<1e-12)
})
test('缺面、不同地面、陡坡与超量分块均停止生成',()=>{
  for(const sample of [()=>({valid:false}),()=>({valid:true,body:'overpass'}),
    ()=>({valid:true,body:'floor',normal:[.999,.01,0]})])
    assert.throws(()=>fitBed({...options,sample}),/范围/)
  assert.throws(()=>fitBed({...options,cell:.001}),/地面过大/)
})
