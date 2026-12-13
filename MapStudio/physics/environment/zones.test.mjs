import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSystem} from './index.mjs'
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' vs '+b)
const body={id:'tip',body:'source',radius:.1,load:18}
const gate={id:'signal',center:[0,0,0],size:[.2,.4,.6]}
const system=(zone={},probe={})=>createSystem({zones:[{...gate,...zone}],probes:[{...body,...probe}]})
const at=(s,tick,position)=>s.step({tick,dt:.1,bodies:position?[{id:'source',position}]:[]})
const cue=x=>x.channels.environment.zones[0]

test('both edges of a fast pass survive one frame; no activation through a rounded corner',()=>{
  const s=system()
  at(s,0,[-1,0,0])
  const hit=at(s,1,[1,0,0])
  assert.deepEqual(hit.events.map(e=>e.phase),['on','off'])
  near(hit.events[0].alpha,.4)
  near(hit.events[1].alpha,.6)
  assert.equal(cue(hit).active,false)
  assert.ok(cue(hit).signal>0)
  const miss=system()
  at(miss,0,[-1,.28,.38])
  assert.deepEqual(at(miss,1,[1,.28,.38]).events,[])
})

test('same crossing times under translated and rotated scales, no false dwell',()=>{
  for(const scale of [.3,1,3.7]) {
    const center=[22,1,-14],yaw=.61
    const point=x=>[center[0]+Math.cos(yaw)*x*scale,1,center[2]-Math.sin(yaw)*x*scale]
    const z={center,yaw,size:gate.size.map(v=>v*scale)}
    const s=system(z,{radius:.1*scale})
    at(s,0,point(1))
    const out=at(s,1,point(-1))
    near(out.events[0].alpha,.4); near(out.events[1].alpha,.6)
    const delay=system({...z,onDelay:.03},{radius:.1*scale})
    at(delay,0,point(-1))
    assert.equal(at(delay,1,point(1)).events.length,0)
  }
})

test('two feet are one person; aggregate loads, delayed release and rewind',()=>{
  const probes=['one','two'].flatMap(actor=>['a','b'].map(joint=>({actor,joint,id:actor+joint,radius:.1,load:120})))
  const s=createSystem({probes,zones:[{...gate,minLoad:340,minSources:2,onDelay:.15,offDelay:.12,travel:[0,-.12,0]}]})
  const one={id:'one',joints:{a:[0,0,0],b:[0,0,0]}}, two={id:'two',joints:{a:[0,0,0]}}
  const f=(tick,actors)=>s.step({tick,dt:.1,actors})
  assert.equal(cue(f(0,[one])).sources,1)
  assert.equal(f(1,[one]).events.length,0)
  assert.equal(f(2,[one,two]).events.length,0)
  const before=JSON.parse(JSON.stringify(s.snapshot()))
  const out=f(3,[two,one])
  near(out.events[0].alpha,.5)
  assert.equal(cue(out).load,360)
  assert.ok(cue(out).offset[1]<0)
  assert.equal(f(4,[]).events.length,0)
  const exit=f(5,[])
  assert.equal(exit.events[0].phase,'off')
  near(exit.events[0].alpha,.2)
  s.restore(before)
  assert.deepEqual(f(3,[two,one]),out)
})

test('all optional responses share the same transformed prop path and support JSON rewind',()=>{
  const config={fields:true,probes:[{...body,offset:[.2,0,0]}],zones:[gate],
    surfaces:[{id:'water',kind:'water',bounds:[-.8,-.5,0,.5],y:.15},
      {id:'soil',kind:'soil',bounds:[0,-.5,.8,.5],cell:.04}],
    spray:{seed:2,maxParticles:48},transfer:{media:[{id:'ink',sources:['water'],targets:['soil']}]},
    flex:{elements:[{id:'reed',anchor:[.1,.5,0],tip:[.1,.1,0]}]}}
  const s=createSystem(config)
  const f=tick=>({tick,dt:1/24,bodies:[{id:'source',position:[-.5+.08*tick,.1,0],rotation:[0,0,0,1]}]})
  for(let tick=0;tick<3;tick++) s.step(f(tick))
  const saved=JSON.parse(JSON.stringify(s.snapshot()))
  const take=()=>Array.from({length:8},(_,i)=>s.step(f(i+3)).channels.environment)
  const out=take()
  assert.ok(out.some(e=>e.zones[0].active))
  assert.ok(out.some(e=>e.spray.emitted>0))
  assert.ok(out.some(e=>e.flex.elements[0].offset>.01))
  assert.ok(out.some(e=>e.transfer.marks.length>0))
  s.restore(saved)
  assert.deepEqual(take(),out)
})

test('editing rejects dangling material and probe bindings before playback',()=>{
  assert.throws(()=>system({probes:['gone']}),/unknown probe/)
  assert.throws(()=>createSystem({transfer:{media:[{id:'paint',sources:['missing'],targets:[]}]}}),/unknown material surface/)
  assert.throws(()=>createSystem({spray:{materials:[{surface:'missing',type:'dust'}]}}),/unknown spray surface/)
})
