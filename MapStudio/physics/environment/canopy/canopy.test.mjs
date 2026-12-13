import test from 'node:test'
import assert from 'node:assert/strict'
import {createCanopy} from './index.mjs'
import {createWind} from '../wind/index.mjs'
const base={x:0,y:0,z:0}
const tree={...base,id:'a',height:4,radius:2,probes:[
  {x:.1,y:0,z:0,h:0,leaf:false,radius:.11},
  {x:.1,y:.88,z:0,h:.22,leaf:false,radius:.11},
  {x:1,y:1.51,z:.13,leaf:true,radius:.1},
  {x:1.25,y:1.56,z:.05,leaf:true,radius:.1},
  {x:0,y:3.89,z:.1,leaf:true,radius:.12}]}
const hit={id:'1',x:.81,y:1.48,z:.1,radius:.44,strength:1.6}
const dt=1/60
const actor={...base,x:1,z:-.04,vz:1.9,id:'A',yaw:0}
const setup=opts=>createCanopy({trees:[tree],...opts})
test('spatial wind acts independently and pins each root at all sample rates',()=>{
  for(const fps of [24,30,60,120]){
    const s=setup({trees:[tree,{...tree,id:'b',x:5}],windAt:x=>({x:x<2?-2:2,y:.4,z:.7})})
    for(let i=0;i<fps*3;i++){
      s.step(1/fps)
      for(const t of s.trees)assert.deepEqual(s.sample(t,t.probes[0]),{x:.1,y:0,z:0})
    }
    const [a,b]=s.trees
    assert.ok(a.dx<-.08&&b.dx>.08&&b.dz>0)
    s.configure({wind:0})
    for(let i=0;i<fps*7;i++)s.step(1/fps)
    assert.ok(Math.abs(a.dx)+Math.abs(b.dx)<1e-4)
  }
})
test('low branch gives a directional forewarning without phantom leaves or drag',()=>{
  for(const side of [1,-1]){
    const s=setup()
    const a={...actor,x:1.125-side*.16,z:-.53}
    s.step(dt,{actors:[a]})
    assert.ok(!s.contacts.length&&!s.leaves.length)
    assert.equal(s.reactions.get('A').side,side)
    for(let i=0;i<20;i++)s.step(dt,{actors:[{...a,z:0}]})
    assert.ok(s.reactions.get('A').guard>.6)
    assert.ok(s.leaves.length&&s.contacts[0].drag>0)
    for(let i=0;i<120;i++)s.step(dt,{actors:[{...a,z:4}]})
    assert.equal(s.reactions.size,0)
  }
})
test('separate IDs, skill priority, no contact below or above the crown, reset',()=>{
  const s=setup()
  for(let i=0;i<30;i++)s.step(dt,{actors:[actor,{...actor,id:'B',action:'cast'},{...actor,id:'C',y:-2},{...actor,id:'D',y:8}]})
  assert.deepEqual([...s.reactions.keys()],['A'])
  assert.deepEqual(s.contacts.map(t=>t.actorId),['A','B'])
  s.reset()
  assert.equal(s.reactions.size+s.leaves.length+s.contacts.length+s.time,0)
  s.step(dt,{actors:[{...actor,vz:0}]})
  assert.equal(s.leaves.length,0)
  assert.equal(s.reactions.size,0)
})
test('one impact per continuous ID, local movement, bounded shedding, deterministic reset',()=>{
  const s=setup({trees:[tree,{...tree,x:8,id:'far'}]})
  const run=()=>{
    for(let i=0;i<12;i++){
      s.step(dt,{hits:[hit,hit]})
      if(!i)assert.ok(s.leaves.length)
      else assert.equal(s.leaves.length,count)
      var count=s.leaves.length
    }
    assert.equal(s.trees[1].bx,0)
    assert.ok(Math.hypot(s.trees[0].bx,s.trees[0].bz)>0)
    assert.ok(s.leaves.every(p=>p.treeId==='a'))
    return JSON.stringify(s.leaves)
  }
  const before=run()
  s.reset()
  assert.equal(run(),before)
  s.reset()
  s.configure({shedding:0,actorResponse:0})
  s.step(dt,{actors:[actor],hits:[hit]})
  assert.equal(s.leaves.length+s.reactions.size,0)
  s.configure({impact:0,brush:0})
  s.reset()
  s.step(dt,{actors:[actor],hits:[hit]})
  assert.equal(s.trees[0].dx,0)
})
test('water and sloping terrain support leaves, wet weather speeds descent',()=>{
  let dry,wet
  for(const rain of [0,1]){
    const s=setup({surface:(x,z)=>({height:.1*x+.2,water:{y:.82}}),maxLeaves:6})
    s.step(dt,{hits:[hit]})
    assert.equal(s.leaves.length,6)
    const start=s.leaves[0].y
    for(let i=0;i<26;i++)s.step(dt,{weather:{rain}})
    if(rain)wet=start-s.leaves[0].y
    else dry=start-s.leaves[0].y
    for(let i=0;i<40;i++)s.step(dt,{weather:{rain}})
    assert.ok(s.leaves.some(p=>p.water&&p.settled&&Math.abs(p.y-.832)<1e-6))
    s.step(6)
    assert.equal(s.leaves.length,0)
  }
  assert.ok(wet>dry)
  const s=setup({surface:(x,z)=>({height:.1*x+.2,water:null})})
  s.step(dt,{hits:[hit]});s.step(2)
  assert.ok(s.leaves.some(p=>p.settled&&Math.abs(p.y-.1*p.x-.212)<1e-6))
})
test('invalid times rejected, zero step and empty scene safe',()=>{
  const s=createCanopy()
  assert.throws(()=>s.step(-1))
  assert.throws(()=>s.step(NaN))
  s.step(0)
  s.step(dt,{hits:[hit],actors:[actor]})
  assert.equal(s.leaves.length+s.reactions.size+s.contacts.length,0)
})
test('large stand, shared spatial field, lazy contact probes, capped leaf pool',t=>{
  const wind=createWind({wind:[2,1],surface:()=>({height:0})})
  let loads=0
  const trees=Array.from({length:512},(_,i)=>({...tree,id:i,x:i%32*4,z:Math.floor(i/32)*4,
    probes:()=>{loads++;return tree.probes}}))
  const s=setup({trees,windAt:wind.sample,maxLeaves:64}),times=[]
  for(let i=0;i<240;i++){
    const actors=[{...actor,x:i*.035}]
    wind.step(dt,{actors})
    const t=performance.now()
    s.step(dt,{actors})
    times.push(performance.now()-t)
  }
  assert.ok(loads<30)
  times.sort((a,b)=>a-b)
  t.diagnostic(JSON.stringify({trees:trees.length,frames:times.length,loads,medianMs:times[120],p95Ms:times[228]}))
  s.step(dt,{hits:[{...hit,radius:220,strength:4}]})
  assert.equal(s.leaves.length,64)
})
