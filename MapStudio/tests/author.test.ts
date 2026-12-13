import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, readWorld, Session, interpret, compile, instructionSchema, nodeSchema, rect } from '../sdk/index.js'
import { footprint, crosses } from '../sdk/layout.js'
import actual from './fixtures/congested.json' with { type:'json' }

test('fit a proposal squeezed between the world boundary, a wide road and a building',()=>{
  const session=new Session(blank())
  const notes:string[]=[]
  const ops=interpret(compile(session.world),instructionSchema.parse(actual),{selection:{ids:[]},report:v=>notes.push(v)})
  const scene=compile(session.propose(ops).world)
  const shapes=scene.objects.filter(o=>!o.sourceId||o.sourceId===o.id).map(o=>footprint(o,scene.library)).filter(x=>!!x)
  assert.equal(shapes.length,5)
  for(const [i,f] of shapes.entries()){
    assert.ok(f.center[1]>-55)
    assert.ok(scene.ground.height(f.center)>=0)
    for(const g of shapes.slice(i+1))assert.equal(crosses(f,g),false)
  }
  assert.equal(notes.length,5)
})
test('modify two individual generated instances, preserving variants and neighbours',()=>{
  const scatter=nodeSchema.parse({id:'bed',name:'混植',body:{kind:'scatter',area:rect([0,0],30),assets:['oak','cedar'],density:15}})
  const session=new Session(readWorld({...blank(),nodes:[scatter]}))
  const scene=compile(session.world)
  const [a,b]=scene.objects
  const ops=interpret(scene,{summary:'调色',actions:[{action:'edit',target:'selection',tint:'#ff2200'}]},{selection:{ids:[a.id,b.id]}})
  const preview=compile(session.propose(ops).world)
  assert.equal(preview.byId.has(a.id)||preview.byId.has(b.id),false)
  const edited=preview.objects.filter(n=>n.tint==='#ff2200')
  assert.deepEqual(edited.map(n=>n.body),[a.body,b.body])
  assert.equal(preview.objects.length,scene.objects.length)
  assert.deepEqual(preview.objects.map(x=>x.position),scene.objects.map(x=>x.position))
})
