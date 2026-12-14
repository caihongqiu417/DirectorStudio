import {test} from 'node:test'
import assert from 'node:assert/strict'
import {closed,union,decompose} from './solid.mjs'

const faces=[[0,2,1],[0,1,3],[0,3,2],[1,2,3]]
const make=(x=0,w=10)=>[[x,0,0],[x+w,0,0],[x,w,0],[x,0,w]]
const tetra=(x,h=[20,20,20])=>decompose(make(x),faces,h)
const near=(x,y)=>assert(Math.abs(x-y)<1.e-9, x+' and '+y)

test('reject open and inconsistently oriented boundaries',()=>{
  closed(faces)
  assert.throws(()=>closed(faces.slice(1)))
  assert.throws(()=>closed(faces.map((f,i)=>i?f:f.slice().reverse())))
  assert.throws(()=>decompose(make(),faces.map(f=>f.slice().reverse()),[10,10,10]))
})

test('a central slab leaves the difference of two similar tetrahedra',()=>{
  const record=union({p:tetra(-5,[2.5,20,20])})
  near(record.cc,(7.5**3-2.5**3)/6000)
  near(union({p:tetra(2.5,[2.5,20,20])}).cc,0)
})

test('overlapping limbs counted once, including a four-way and a nested intersection',()=>{
  const a=tetra(0),b=tetra(5)
  const z=union({a,b,c:a,d:b})
  near(z.common['a+b+c+d'],.125/6)
  near(z.cc,(2-.125)/6)
  const c=decompose(make(1,3),faces,[20,20,20])
  near(union({a,c}).cc,1/6)
})
