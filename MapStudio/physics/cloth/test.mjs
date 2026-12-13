import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSystem } from './index.mjs'
import { closest,sub,norm } from './contact.mjs'
import { blank,populate,preview,sample,settings } from './takes.mjs'

const dt=1/30
const base={tick:0,time:0,dt,bodies:[],actors:[],events:[]}
const near=(a,b)=>assert(Math.abs(a-b)<1e-10,[a,b].join(' != '))
const segment={id:'thread',kind:'rope',vertices:[[-1,1,0],[1,1,0]]}
const face={id:'mesh',kind:'cloth',vertices:[[-1,0,0],[1,0,0],[0,2,0]],triangles:[[0,1,2]]}
const get=(s,f=base)=>s.step(f).channels.cloth.items[0]

test('面内、绳段中间、平行、过面与退化形状的距离',()=>{
  const [p,q,r]=face.vertices
  const mid=closest(p,q,r,[0,1,0.3],[0,1,0.6])
  near(mid.d2,0.09)
  assert.deepEqual(mid.w,[0.25,0.25,0.5])
  near(closest(p,q,r,[0,1,-1],[0,1,1]).d2,0)
  near(closest(p,q,r,[-2,1,0.1],[2,1,0.1]).d2,0.01)
  near(closest(p,q,null,[0,-1,0.2],[0,1,0.2]).d2,0.04)
  near(closest(p,p,p,q,q).d2,4)
})

test('全部顶点在球外时，仍处理面内和段内穿入',()=>{
  for (const item of [face,segment]) {
    const colliders=[{id:'small',a:[0,1,-0.02],radius:0.05}]
    const s=createSystem({gravity:[0,0,0],items:[item],colliders,hz:30})
    const o=get(s)
    assert.deepEqual(o.metrics.hits,['small'])
    assert(o.metrics.penetration<1e-5)
    assert(o.vertices.every(p=>p[2]>0))
  }
})

test('快速移动的外部球经过长绳中部，子步捕捉碰撞，报告预算不足',()=>{
  const config={items:[segment],gravity:[0,0,0],colliders:[{id:'probe',body:'orb',radius:0.05}]}
  const advance=z=>({...base,bodies:[{id:'orb',position:[0,1,z],rotation:[0,0,0,1]}]})
  const s=createSystem(config)
  get(s,advance(-0.3))
  const o=s.step(advance(0.3)).channels.cloth
  assert(o.substeps>8 && !o.limited)
  assert.deepEqual(o.items[0].metrics.hits,['probe'])
  assert(o.items[0].vertices[0][2]>0.3)
  const capped=createSystem({...config,maxSteps:2})
  get(capped,advance(-0.3))
  assert(capped.step(advance(0.3)).channels.cloth.limited)
})

test('旋转局部锚、演员插值锚、不可满足的固定点穿入均如实报告',()=>{
  const pins=[{index:0,body:'base',offset:[1,0,0]},{index:1,actor:'a',joint:'u',jointB:'v',blend:0.5}]
  const f={...base,bodies:[{id:'base',position:[0,1,0],rotation:[0,1,0,0]}],
    actors:[{id:'a',joints:{u:[1,0,0],v:[1,2,0]}}]}
  const s=createSystem({items:[{...segment,pins}],colliders:[{id:'bad',radius:0.06,a:[0,1,0]}]})
  const o=get(s,f)
  assert.deepEqual(o.vertices,segment.vertices)
  near(o.metrics.pinError,0); near(o.metrics.penetration,0.072)
  assert.equal(o.metrics.worst.face,0)
  assert.throws(()=>get(s),/missing body/)
})

test('输入、输出和快照互不别名，错误恢复不能留下半写状态',()=>{
  const config={items:[segment],groundY:0.975}
  const s=createSystem(config), t=createSystem(config), before=s.snapshot()
  const saved=structuredClone(base)
  const out=get(s)
  out.vertices[0][1]=100
  assert.deepEqual(base,saved)
  s.restore(before)
  before.items[0].v[0][1]=NaN
  assert.throws(()=>s.restore(before))
  assert.throws(()=>s.restore(createSystem().snapshot()))
  for (let k=0;k<10;k++) assert.deepEqual(get(s),get(t))
  near(get(s).vertices[0][1],0.987)
  assert.throws(()=>get(s,{...base,dt:0}))
  assert.throws(()=>createSystem({items:[face,face]}))
  assert.throws(()=>createSystem({items:[{...face,triangles:[[0,1,2],[1,0,2]]}]}))
})

test('拨帘和绕柱两版的手掌与前臂均避开自身躯干，双臂够得到目标',()=>{
  const doc=populate(blank())
  const candidate=preview(preview(doc,{shot:0,key:'sweep',value:0.135}),{shot:1,key:'reach',value:0.765})
  for (const p of [doc,candidate]) for (const shot of p.shots) {
    for (let k=0;k<shot.frames;k++) for (const {joints:j} of sample(shot,k,p.fps).actors) {
      for (const side of ['Right','Left']) {
        const e=j[side+'Forearm'],w=j[side+'Hand']
        near(norm(sub(e,w)),0.34)
        near(norm(sub(e,j[side+'UpperArm'])),0.34)
        assert(closest(w,w,null,j.Chest,j.Pelvis).d2>=(0.064+0.165)**2)
        assert(closest(w,e,null,j.Chest,j.Pelvis).d2>=(0.049+0.165)**2)
      }
    }
  }
})

test('两段表演全程，固定边、形变、路径、碰撞、回落和快照恢复',()=>{
  for (const shot of populate(blank()).shots) {
    const s=createSystem(settings(shot))
    const hits=new Set()
    let maxShift=0,atEnd=0, maxStrain=0
    const rest=settings(shot).items[0].vertices
    for (let k=0;k<shot.frames;k++) {
      const frame=sample(shot,k), copy=structuredClone(frame)
      const state=k===64 && JSON.parse(JSON.stringify(s.snapshot()))
      const out=s.step(frame).channels.cloth
      assert.deepEqual(frame,copy)
      if (state) {
        s.restore(state)
        assert.deepEqual(s.step(frame).channels.cloth,out)
      }
      assert(!out.limited)
      for (const {metrics:m} of out.items) {
        assert.equal(m.pinError,0)
        assert(m.penetration<0.0001)
        assert(m.maxStretch<0.05)
        for (const id of m.hits) hits.add(id)
        if (m.strain) maxStrain=Math.max(maxStrain,m.strain)
      }
      atEnd=Math.max(...out.items[0].vertices.map((v,i)=>norm(sub(v,rest[i]))))
      maxShift=Math.max(maxShift,atEnd)
    }
    assert(maxShift>0.25 && atEnd<0.05)
    if (shot.type==='panel') assert(hits.has('a/Chest') && hits.has('a/RightHand'))
    else assert(hits.has('post') && maxStrain>0.01)
  }
})
