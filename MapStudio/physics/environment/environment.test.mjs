import test from 'node:test'
import assert from 'node:assert/strict'
import {createSystem,rigidImpulses} from './index.mjs'

const pad={id:'pad',actor:'A',joint:'heel',toe:'toe',radius:.08,load:335}
const buoy={id:'buoy',body:'B',radius:.1}
const surface=(kind,changes={})=>({id:kind,kind,bounds:[-.6,-.5,.6,.5],cell:.04,...changes})
function shot(kinds=['water','grass','soil'],probes=[pad,buoy]) {
  return createSystem({probes,fields:true,surfaces:kinds.map(k=>typeof k==='string'?surface(k):k)})
}
const body=(tick,position,rotation)=>({tick,dt:1/24,bodies:[{id:'B',position,rotation}]})
const foot=(tick,x,y=.08,z=0)=>({tick,dt:1/24,actors:[{id:'A',joints:{heel:[x,y,z],toe:[x+.16,y,z]}}]})
const run=(s,f)=>s.step(f).channels.environment
const near=(a,b,e=1e-10)=>assert.ok(Math.abs(a-b)<=e,a+' vs '+b)

test('sphere volume, depth cutoff, force, and rotated body-local offset',()=>{
  const s=shot([surface('water',{depth:.4,drag:0})],[{...buoy,offset:[.1,0,0]}])
  const c=run(s,body(0,[.1,0,0],[0,1,0,0])).contacts[0]
  near(c.position[0],0)
  near(c.fraction,.5)
  near(c.buoyancy,9.81*1000*2*Math.PI*.1**3/3)
  near(run(s,body(1,[0,-.2,0])).contacts[0].fraction,1)
  near(run(s,body(2,[0,-.4,0])).contacts[0].fraction,.5)
  assert.equal(run(s,body(3,[0,-.6,0])).contacts.length,0)
})

test('fast frame crossing produces both edges and impulse but no stale contact',()=>{
  const s=shot(['water'])
  run(s,body(0,[-1,0,0]))
  const {events,channels:{environment:e}}=s.step(body(1,[1,0,0]))
  assert.deepEqual(events.map(x=>x.phase),['enter','exit'])
  assert.ok(events[0].alpha<events[1].alpha)
  assert.equal(e.contacts.length,0)
  assert.deepEqual(rigidImpulses(e),[])
  assert.ok(e.measuredImpulses[0].impulse[1]>0)
  assert.ok(e.measuredImpulses[0].impulse[0]<0)
  assert.ok(e.surfaces[0].peak>0)
})

test('a held sphere does not keep splashing, waves propagate and decay without DC drift',()=>{
  const s=shot(['water'])
  run(s,body(0,[0,.2,0]))
  const wet=body(1,[0,0,0])
  const start=s.step(wet)
  const peak=start.channels.environment.surfaces[0].peak
  assert.ok(peak>0)
  let grid,remote=0
  for(let tick=2;tick<=160;tick++) {
    const out=s.step({...wet,tick})
    assert.equal(out.events.length,0)
    grid=out.channels.environment.surfaces[0]
    remote=Math.max(remote,Math.abs(grid.height[grid.nx*12+3]))
  }
  assert.ok(remote>1e-6)
  assert.ok(grid.peak<peak*.001)
  near(grid.height.reduce((a,b)=>a+b),0)
  const exit=s.step(body(161,[0,.22,0]))
  assert.equal(exit.events[0].phase,'exit')
  assert.ok(exit.channels.environment.surfaces[0].peak>1e-5)
  assert.equal(s.step({...wet,tick:162}).events[0].phase,'enter')
})

test('grass bends under a stationary sole, releases after dropout and re-enters without a phantom sweep',()=>{
  const s=shot(['grass'])
  run(s,foot(0,0,.55))
  let grid
  for(let tick=1;tick<=36;tick++) grid=run(s,foot(tick,0)).surfaces[0]
  assert.ok(grid.peak>.25 && grid.peak<.29)
  assert.equal(s.step({tick:37,dt:1/24}).events[0].phase,'exit')
  for(let tick=38;tick<=86;tick++) grid=run(s,{tick,dt:1/24}).surfaces[0]
  assert.ok(grid.peak<.0001)
  assert.equal(s.step(foot(87,-.45)).events[0].phase,'enter')
  assert.ok(run(s,foot(88,-.45)).surfaces[0].peakXZ[0]<-.25)
})

test('two-point sole imprint follows toe, load, clearance, recovery and persistence',()=>{
  const press=(load,y=.08)=>run(shot(['soil'],[{...pad,load}]),foot(0,0,y)).surfaces[0]
  assert.ok(press(300).peak>press(30).peak)
  assert.equal(press(300,.10).peak,0)
  assert.equal(press(0).peak,0)
  const s=shot([surface('soil',{recovery:0})])
  const g=run(s,foot(0,0)).surfaces[0]
  assert.ok(g.depression[g.nx*12+19]>0)
  assert.equal(g.depression[g.nx*12+11],0)
  assert.deepEqual(run(s,{tick:1,dt:1}).surfaces[0],g)
  const other=shot(['soil'])
  const a=run(other,foot(0,0)).surfaces[0].peak
  const b=run(other,{tick:1,dt:1}).surfaces[0].peak
  near(b,a*Math.exp(-1/25))
})

test('simultaneous contacts, pure input, detached output, JSON rewind and exact re-simulation',()=>{
  const s=shot(), original=s.snapshot()
  const f={...foot(0,0),bodies:body(0,[.3,.05,0]).bodies}
  const copy=structuredClone(f)
  const a=s.step(f)
  assert.deepEqual(copy,f)
  assert.ok(a.events.length>=4)
  const saved=JSON.parse(JSON.stringify(s.snapshot()))
  a.channels.environment.surfaces[0].height[0]=100
  a.channels.environment.contacts[0].position[1]=99
  const expected=s.step(foot(1,.1))
  const other=shot()
  other.restore(saved)
  assert.deepEqual(other.step(foot(1,.1)),expected)
  s.restore(original)
  s.step(f)
  assert.deepEqual(s.step(foot(1,.1)),expected)
  assert.throws(()=>s.step(foot(1,.1)))
  assert.throws(()=>shot(['water']).restore(saved))
})

test('invalid input rejected before stepping, other systems unaffected',()=>{
  assert.throws(()=>shot([surface('water',{cell:0})]))
  assert.throws(()=>shot(['water'],[pad,pad]))
  const s=shot()
  const before=s.snapshot()
  assert.throws(()=>s.step(body(0,[NaN,0,0])))
  assert.throws(()=>s.step({tick:0,dt:0}))
  assert.deepEqual(s.snapshot(),before)
})

test('surface selection and body-only feedback with bounded drag',()=>{
  const system=shot(['water','grass','soil'],[{...pad,surfaces:['water']},{...buoy,load:30,mass:1,surfaces:['soil','water']}])
  const input={...foot(0,.1,.03),bodies:body(0,[-.3,.1,0]).bodies}
  const first=run(system,input)
  assert.ok(first.contacts.some(c=>c.body && c.kind==='soil'))
  assert.equal(first.surfaces[1].peak,0)
  const e=run(system,{...input,tick:1,bodies:body(1,[.3,.03,0]).bodies})
  assert.ok(e.measuredImpulses.some(c=>c.actor))
  const bridged=rigidImpulses(e)
  assert.equal(bridged.length,1)
  assert.equal(bridged[0].body,'B')
  assert.equal(bridged[0].type,'rigid.impulse')
  assert.ok(Math.abs(bridged[0].impulse[0])<.6*24)
  bridged[0].impulse.fill(0)
  assert.ok(e.impulses[0].impulse[1]>0)
})

test('arbitrary IDs and world translation preserve responses, and inspection is detached',()=>{
  function sample(x,z) {
    const id='marker/ζ::1'
    const sim=createSystem({surfaces:['grass','soil','water'].map(kind=>surface(kind,
      {bounds:[x-.5,z-.5,x+.5,z+.5],cell:.03125})),probes:[{body:id,id:'自然 2',radius:.09,load:12}]})
    for(let tick=0;tick<10;tick++) run(sim,{tick,dt:1/60,bodies:[{id,position:[x+(tick-4)/16,.078125,z]}]})
    const data=sim.readFields()
    data[1].depression.fill(123)
    assert.ok(sim.readFields()[1].depression.every(d=>d<1))
    return sim.readFields().map(s=>s.peak)
  }
  const a=sample(0,0), b=sample(-13,44)
  a.forEach((v,k)=>{assert.ok(v>0); near(v,b[k])})
})

test('water holding force is frame-rate independent for an already immersed stationary sphere',()=>{
  function sum(fps) {
    const s=shot(['water'])
    let impulse=0
    for(let tick=0;tick<fps;tick++) {
      const e=run(s,{...body(tick,[0,0,0]),dt:1/fps})
      impulse+=e.impulses[0].impulse[1]
      assert.equal(e.surfaces[0].peak,0)
    }
    return impulse
  }
  near(sum(24),sum(60))
})
