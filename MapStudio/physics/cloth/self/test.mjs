import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../material.mjs'
import { closest, norm, sub } from '../contact.mjs'
import { createContacts } from './index.mjs'

const near=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<=tol,a+' vs '+b)
const rope=(id,vertices)=>({id,kind:'rope',radius:0.02,vertices})
const cloth=(id,vertices)=>({id,kind:'cloth',radius:0.02,vertices,triangles:[[0,1,2]]})
const fixed=s=>({...s,pins:s.vertices.map((_,index)=>({index}))})
const xLine=rope('x',[[-1,0,0],[1,0,0]])
const zLine=rope('z',[[0,0,-1],[0,0,1]])
const plane=cloth('base',[[-2,0,-2],[0,0,2],[2,0,-2]])
function setup(...specs) {
  const items=specs.map(material), c=createContacts(specs)
  for (const m of items) m.old=m.x.slice()
  return {items,read:()=>c.measure(items),solve(n=1) {
    for (let i=0;i<n;i++) c.project(items,1/240)
  }}
}

test('one folded sheet, non-neighboring triangles, lower rows pinned',()=>{
  const vertices=[],triangles=[]
  for (const [x,y] of [[0,0],[1,0],[2,0],[2,0.18],[1,0.18],[0,0.18]]) {
    const i=vertices.length
    vertices.push([x,y,-0.3],[x,y,0.3])
    if (i) triangles.push([i-2,i-1,i],[i,i-1,i+1])
  }
  const pins=vertices.slice(0,8).map((_,index)=>({index}))
  const {items:[m],read,solve}=setup({id:'fold',kind:'cloth',vertices,triangles,pins,radius:0.03})
  near(read().penetration,0)
  for (let i=8;i<m.x.length;i++) m.x[i]=[m.x[i][0],0.035,m.x[i][2]]
  near(read().self.penetration,0.025)
  solve(2)
  near(read().penetration,0)
  assert.ok(m.x.slice(8).every(p=>p[1]>=0.06-1e-12))
  assert.deepEqual(m.x.slice(0,8),vertices.slice(0,8))
  assert.deepEqual(m.old,vertices)
})

test('crossed segments within one rope, deterministic fallback and no stored contact state',()=>{
  const spec=rope('knot',[...xLine.vertices,...zLine.vertices])
  const {items,read,solve}=setup(spec),[m]=items
  const before=read()
  near(before.penetration,0.04)
  assert.deepEqual([before.self.touching,before.inter.touching],[1,0])
  assert.deepEqual([before.worst.a.face,before.worst.b.face],[0,2])
  assert.deepEqual(before.worst.a.weights,[0.5,0.5])
  assert.deepEqual(JSON.parse(JSON.stringify(before)),before)
  solve(5)
  near(read().penetration,0)
  const first=m.x
  m.x=structuredClone(spec.vertices)
  solve(5)
  assert.deepEqual(m.x,first)
  assert.deepEqual(m.old,spec.vertices)
})

test('incident faces and consecutive segments have no self constraints',()=>{
  const square={...plane,vertices:[...plane.vertices,[2,0,2]],triangles:[[0,1,2],[1,3,2]]}
  for (const spec of [square,rope('turn',[[0,0,0],[1,0,0],[1,0.01,0]])]) {
    const {items,read,solve}=setup(spec)
    assert.equal(read().candidates,0)
    solve()
    assert.deepEqual(items[0].x,spec.vertices)
  }
})

test('interior layer contacts, unequal radii, no shared topology across items',()=>{
  const top=cloth('top',[[-0.1,0.008,-0.1],[0,0.008,0.1],[0.1,0.008,-0.1]])
  const {items:[a,b],read,solve}=setup(fixed(plane),{...top,radius:0.01})
  near(read().inter.penetration,0.022)
  assert.ok(read().worst.a.weights.every(v=>v>0))
  solve(5)
  near(read().penetration,0)
  assert.deepEqual(a.x,plane.vertices)
  assert.ok(b.x.every(v=>v[1]>0.029999))
})

test('locked piercing segment counts even if all vertices are far from the triangle',()=>{
  const seg=rope('needle',[[0,0.5,0],[0,-0.5,0]])
  const {items,read,solve}=setup(fixed(seg),fixed(plane))
  assert.equal(read().locked,1)
  near(read().worst.distance,0)
  assert.deepEqual(read().worst.a.weights,[0.5,0.5])
  solve(3)
  assert.deepEqual(items[0].x,seg.vertices)
  near(read().penetration,0.04)
})

test('an initially piercing segment does not reverse correction at each new intersection',()=>{
  const seg=rope('through',[[0,-0.1,0],[0,0.1,0]])
  const {items:[,m],read,solve}=setup(fixed(plane),seg)
  near(read().penetration,0.04)
  solve(8)
  near(read().penetration,0)
  assert.ok(m.x[0][1]*m.x[1][1]>0)
})

test('dual mass correction, matching pair velocity change in mass-weighted sum',()=>{
  const {items:[a,b],read,solve}=setup(xLine,{...zLine,density:0.24})
  solve()
  near(read().penetration,0)
  near(norm(sub(a.x[0],a.old[0])),0.03)
  near(norm(sub(b.x[0],b.old[0])),0.01)
  near(a.x[0][1]+3*b.x[0][1],0)
})

test('old material side for substep overshoot at a crossing',()=>{
  const {items:[,m],read,solve}=setup(fixed(xLine),zLine)
  m.old=m.x.map(([x,,z])=>[x,0.1,z])
  m.x=m.x.map(([x,,z])=>[x,-0.15,z])
  near(read().penetration,0)
  solve()
  for (const p of m.x) near(p[1],0.04)
})

test('collapsed primitives and parallel overlap stay finite',()=>{
  for (const spec of [plane,zLine]) {
    const {items:[a,b],read,solve}=setup(spec,xLine)
    for (const m of [a,b]) {
      m.x=m.x.map(()=>[0,0,0])
      m.old=m.x.slice()
    }
    near(read().penetration,0.04)
    solve(8)
    assert.ok([...a.x,...b.x].flat().every(Number.isFinite))
    assert.ok(read().penetration<0.04)
  }
  const {read,solve}=setup(xLine,{...xLine,id:'parallel'})
  solve(8)
  near(read().penetration,0)
})

test('self and inter switches, bad item order and invalid step',()=>{
  const specs=[rope('knot',[...xLine.vertices,...zLine.vertices]),{...xLine,id:'foreign'}]
  const {items}=setup(...specs)
  assert.equal(createContacts(specs,{inter:false}).measure(items).inter.touching,0)
  assert.equal(createContacts(specs,{self:false}).measure(items).self.touching,0)
  const c=createContacts(specs)
  assert.throws(()=>c.project(items,0),/step/)
  assert.throws(()=>c.measure([...items].reverse()),/mismatch/)
  assert.deepEqual(createContacts([]).measure([]).worst,null)
})

// 穷举调用母模块的段到图元距离，绕开宽相、方向筛选和投影。
test('seeded exhaustive reference for a mixed broad phase',()=>{
  let seed=629
  const point=()=>Array.from({length:3},()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**31-1))
  const specs=Array.from({length:22},(_,i)=>i%2 ? rope('s'+i,[point(),point()]) : cloth('t'+i,[point(),point(),point()]))
  specs.push(rope('far',[[100,0,0],[100,1,0]]))
  const {items,read}=setup(...specs)
  let count=0,peak=0
  for (const a of items) for (const b of items) if (a.id<b.id) {
    let d2=Infinity
    for (const [p,q] of [[a,b],[b,a]]) for (let j=0;j<q.x.length;j++) {
      const hit=closest(p.x[0],p.x[1],p.x[2],q.x[j],q.x[(j+1)%q.x.length])
      d2=Math.min(d2,hit.d2)
    }
    const depth=a.radius+b.radius-Math.sqrt(d2)
    if (depth>=-0.0001) count++
    peak=Math.max(peak,depth)
  }
  assert.ok(count>0)
  assert.equal(read().touching,count)
  near(read().penetration,peak)
  assert.ok(read().candidates<items.length*(items.length-1)/2)
})
