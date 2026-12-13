import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, nodeSchema } from '../sdk/model.js'
import { Session, readWorld, type Op } from '../sdk/session.js'
import { compile, detach, extract, removeNodes, walk } from '../sdk/compiler.js'
import { planPoint, outline } from '../sdk/selection.js'
import { polygonArea } from '../sdk/geometry.js'

const road=nodeSchema.parse({id:'line',name:'小径',body:{kind:'path',points:[[0,-15],[0,15]]}})
const light=nodeSchema.parse({id:'item',name:'路灯',body:{kind:'prop',asset:'lantern'},anchor:{path:'line',t:.5,side:3}})
const initial=()=>readWorld({...blank(),nodes:[road,light]})
test('preview cannot write or mutate the current project, cancel and stale results are safe',()=>{
  const s=new Session(blank())
  const old=JSON.stringify(s.world)
  const a=s.propose([{op:'insert',node:road}])
  assert.throws(()=>a.world.nodes.push(light))
  s.discard(a.id)
  assert.equal(JSON.stringify(s.world),old)
  assert.throws(()=>s.approve(a.id))
  const b=s.propose([{op:'insert',node:road}])
  const c=s.propose([{op:'insert',node:road},{op:'insert',node:light}])
  assert.throws(()=>s.approve(b.id))
  s.approve(c.id)
  assert.throws(()=>s.approve(c.id))
  assert.throws(()=>s.propose([{op:'delete',id:light.id}],'stale',0))
  const back=s.undo()
  assert.equal(s.world.nodes.length,2)
  s.approve(back.id)
  assert.equal(JSON.stringify(s.world),old)
  const again=s.redo()
  assert.equal(s.world.nodes.length,0)
  assert.equal(s.approve(again.id).nodes.length,2)
})
test('unmentioned fields survive partial edits including defaulted fields',()=>{
  const s=new Session(blank('高原',88))
  s.approve(s.propose([{op:'sky',values:{hour:6}},{op:'terrain',values:{form:'ridge',span:250}}]).id)
  const next=s.propose([{op:'sky',values:{wet:.65}},{op:'terrain',values:{relief:20}},{op:'info',values:{story:'无人'}}])
  assert.equal(next.world.sky.hour,6);assert.equal(next.world.sky.wet,.65)
  assert.equal(next.world.terrain.form,'ridge');assert.equal(next.world.terrain.span,250)
  assert.equal(next.world.title,'高原');assert.equal(next.world.seed,88)
})
test('invalid, stale, dangling, duplicate and locked edits are atomic',()=>{
  const s=new Session(initial())
  assert.throws(()=>s.propose([{op:'delete',id:road.id}]))
  assert.throws(()=>s.propose([{op:'insert',node:road}]))
  assert.throws(()=>s.propose([{op:'delete',id:light.id},{op:'sky',values:{wet:1.8}}]))
  assert.equal(s.world.nodes.length,2)
  s.approve(s.propose([{op:'lock',id:light.id,value:true}]).id)
  assert.throws(()=>s.propose([{op:'lock',id:light.id,value:false},{op:'delete',id:light.id}]))
  assert.throws(()=>s.propose([{op:'replace',node:{...road,position:[1,0,0]}}]))
  assert.throws(()=>readWorld({...initial(),format:'not-world'}))
})
test('along-road anchors follow and delete can detach at the world pose',()=>{
  const s=new Session(initial())
  const after=compile(s.approve(s.propose([{op:'replace',node:{...road,position:[8,0,-4]}}]).id))
  const pose=after.byId.get('item')!.position
  assert.ok(Math.hypot(pose[0]-11,pose[1],pose[2]+4)<1e-8)
  const restored=compile(s.approve(s.propose(removeNodes(after,['line'])).id))
  assert.deepEqual(restored.byId.get('item')!.position,pose)
  assert.equal(restored.world.nodes[0].anchor,undefined)
})
test('same seed reproduces scatter, single instance promotion persists on reload',()=>{
  const forest=nodeSchema.parse({id:'forest',name:'林地',body:{kind:'scatter',
    assets:['pine','oak'],density:7,area:[[-20,-20],[20,-20],[20,20],[-20,20]]}})
  const s=new Session({...blank(),nodes:[road,forest]})
  const a=compile(s.world)
  assert.deepEqual(a.objects,compile(readWorld(JSON.parse(JSON.stringify(s.world)))).objects)
  assert.ok(a.objects.length>20)
  assert.ok(a.objects.slice(1).every(n=>Math.abs(n.position[0])>1.6))
  const item=a.objects[8]
  const b=compile(s.approve(s.propose(extract(a,item.id)).id))
  assert.ok(!b.byId.has(item.id))
  assert.deepEqual(b.objects.find(v=>v.id.startsWith('item_'))!.position,item.position)
})
test('the floor below a bridge remains distinct and walls stop a walker',()=>{
  const bridge=nodeSchema.parse({id:'b',name:'人行桥',body:{kind:'path',use:'bridge',points:[[-6,0],[6,0]],height:5}})
  const wall=nodeSchema.parse({id:'a',name:'墙面',position:[4,0,0],body:{kind:'shape'}})
  const site=compile(readWorld({...blank(),nodes:[bridge,wall]}))
  assert.equal(site.ground.floor([0,0],0),0)
  assert.ok(site.ground.floor([0,0],6)>5)
  assert.ok(walk(site,[0,0,0],20,1)[0]<3)
})
test('two plan pins apply scale and rotation without stretching',()=>{
  const board={width:100,height:50,pins:[{uv:[0,0] as [number,number],at:[1,1] as [number,number]},{uv:[1,0] as [number,number],at:[1,11] as [number,number]}]}
  assert.deepEqual(planPoint(board,[.5,1],80),[-4,6])
  assert.ok(polygonArea(outline({tool:'brush',points:[[1,2],[9,2]],radius:2}))>40)
})
