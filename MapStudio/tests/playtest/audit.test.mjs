import test from 'node:test'
import assert from 'node:assert/strict'
import {strToU8,zipSync} from 'fflate'
import {blank,Session} from '../../sdk/index.ts'
import {compare,unpack,routes} from './audit.mjs'

const bundle=w=>zipSync({'world.json':strToU8(JSON.stringify(w))})
const state=s=>unpack(bundle(s.world))
const insert=(id,body)=>({op:'insert',node:{id,name:id,body}})
function prepare(points){
  const s=new Session(blank())
  const p=s.propose([insert('run',{kind:'path',points,curve:0})])
  s.approve(p.id)
  return s
}
test('rejection and undo match entire confirmed state, including world identity',()=>{
  const s=prepare([[-7,0],[7,0]]),base=state(s)
  const p=s.propose([{op:'info',values:{title:'B'}}])
  assert(compare(base,state(s)).equal)
  s.discard(p.id)
  assert(compare(base,state(s)).equal)
  s.approve(s.propose([{op:'lock',id:'run',value:true}]).id)
  const edited=state(s)
  assert.deepEqual(compare(base,edited).diff.modified,['run'])
  s.approve(s.undo().id)
  assert(compare(base,state(s)).equal)
  s.approve(s.redo().id)
  assert(compare(edited,state(s)).equal)
  assert.equal(compare(edited,unpack(bundle({...s.world,id:'different'}))).equal,false)
})
test('no route is distinct from a walkable route',()=>{
  assert.equal(routes(state(new Session(blank())).site).state,'noDeck')
  const [road]=routes(state(prepare([[-7,0],[7,0]])).site).roads
  assert.equal(road.legs.flat().length,8)
  assert.equal(road.allDirections,true)
  assert(Math.abs(road.length-14)<.001)
})
test('closed seam still traverses four spans in each direction',()=>{
  const s=prepare([[-6,-6],[-6,6],[6,6],[6,-6],[-6,-6]])
  const [road]=routes(state(s).site).roads
  assert(road.seam<1e-5)
  assert(road.allDirections)
  assert(road.legs.flat().every(q=>q.length>0))
})
test('a blocking solid breaks a walk even if the road object survives',()=>{
  const s=prepare([[-8,0],[8,0]])
  s.approve(s.propose([insert('block',{kind:'shape',shape:'box',width:4,height:3,depth:4})]).id)
  const result=routes(state(s).site)
  assert.equal(result.roads[0].allDirections,false)
  assert(result.rejections.some(r=>r.reason==='obstacle'))
})
test('malformed node identity is not silently accepted',()=>{
  const w=prepare([[-8,0],[8,0]]).world
  assert.throws(()=>unpack(bundle({...w,nodes:[...w.nodes,...w.nodes]})),/重复/)
})
