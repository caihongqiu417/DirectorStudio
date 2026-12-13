import test from 'node:test'
import assert from 'node:assert/strict'
import {checkDocument,delta} from './compare.mjs'

const p={x:0,y:1,z:-2},r={x:0,y:0,z:0},s={x:1,y:1,z:1}
const key=(frame,curve)=>({frame,position:p,rotation:r,scale:s,curve})
const frames=[{tick:3,id:'obj',position:[0,1,-2],rotation:[0,0,0,1],scale:[1,1,1]}]
const original={duration:4,props:[{id:'obj',motion:[],position:p,rotation:r,scale:s,wear:[]}],
  actors:[{id:'a',poses:[{id:'old'}]},{id:'b',position:r}],
  handoffs:[{id:'h',prop:'obj',giver:'a',receiver:'b',carryStart:0,frame:1,carryEnd:-1,release:3,missOnPurpose:false}],
  shots:[{frame:2,zoom:1}]}
const pose={id:'arm',start:3,hold:1,fadeOut:6,joints:[{joint:'arm',degrees:p}]}
function handoff(){
  const copy=structuredClone(original)
  copy.props[0].motion=[key(2,'Hold'),key(3,'Linear')]
  copy.actors[1].position={...r,z:.2}
  copy.actors[0].poses.push(structuredClone(pose))
  Object.assign(copy.handoffs[0],{carryEnd:3,release:1,missOnPurpose:true})
  return copy
}
const check=copy=>checkDocument(original,copy,frames,[0,0,.2],pose)
test('核对演员及独立缓出键，拒绝其他改动',()=>{
  assert.equal(check(handoff()).control,'handoff')
  for(const mutate of [d=>d.actors[0].poses[1].fadeOut++,d=>d.actors[0].poses.shift(),
    d=>d.shots[0].zoom++,d=>d.actors[1].position.z=-.2,d=>d.handoffs[0].carryEnd++,
    d=>d.props[0].motion.shift(),d=>d.props[0].motion[0].frame--]){
    const copy=handoff()
    mutate(copy)
    assert.throws(()=>check(copy))
  }
})
test('穿戴截止帧属于原穿戴段，不能占用自由运动首帧',()=>{
  const a=structuredClone(original)
  a.handoffs=[]
  a.props[0].wear=[{id:'w',start:0,end:3}]
  const b=structuredClone(a)
  b.props[0].motion=handoff().props[0].motion
  assert.throws(()=>checkDocument(a,b,frames))
  b.props[0].wear[0].end=2
  assert.equal(checkDocument(a,b,frames).control,'wear')
})
test('姿态误差考虑四元数符号，以毫米和角度计量',()=>{
  const a=frames[0],b={...a,rotation:[0,0,0,-1]}
  assert.equal(delta(a,b).degrees,0)
  b.rotation=[0,.5,0,Math.sqrt(.75)]
  b.position=[.001,1,-2]
  const d=delta(a,b)
  assert.equal(d.mm,1)
  assert(Math.abs(d.degrees-60)<1e-8)
  assert.throws(()=>delta(a,{...b,rotation:[0,0,0,0]}))
})
