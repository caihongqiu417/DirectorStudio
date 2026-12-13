import test from 'node:test'
import assert from 'node:assert/strict'
import {createSpray} from './spray.mjs'
import {createSystem} from './index.mjs'

const surface={id:'surface / α',kind:'water',y:0,bounds:[-1,-1,1,1],cell:.05}
const probe={id:'toe',actor:'a',joint:'toe',radius:.08,load:300}
function shot(settings={},options={}) {
  const scene=createSystem({surfaces:[surface],probes:[probe],...settings})
  const fx=createSpray(options)
  return (tick,p,dt=1/24)=>{
    const frame={tick,dt,actors:p?[{id:'a',joints:{toe:p}}]:[]}
    const {events,channels:{environment}}=scene.step(frame)
    const input={...environment,events}, before=structuredClone(input)
    const result=fx.step(frame,input)
    assert.deepEqual(input,before)
    return result
  }
}
function step(fx,tick,x,dt=1/24,velocity=[1,0,0],id=surface.id) {
  const c={surface:id,probe:'p',kind:'water',position:[x,0,0]}
  const events=tick===0?[{...c,alpha:0,phase:'enter',position:[0,0,0]}]:[]
  return fx.step({tick,dt},{contacts:[c],events,surfaces:[{...surface,id}],velocities:{p:velocity}})
}
test('world trajectory controls splash, stillness, lift, re-entry and tracking loss',()=>{
  const run=shot()
  assert.equal(run(0,[0,.14,0]).emitted,0)
  const first=run(1,[0,.05,0])
  assert.ok(first.emitted>0&&first.particles.every(p=>p.type==='droplet'&&p.position[1]>0))
  for(let tick=2;tick<24;tick++) assert.equal(run(tick,[0,.05,0]).emitted,0)
  assert.equal(run(24,[0,.05,0]).particles.length,0)
  assert.ok(run(25,[0,.2,0]).emitted>0)
  assert.ok(run(26,[0,.05,0]).emitted>first.emitted)
  assert.equal(run(27,null).emitted,0)
  assert.equal(run(28,[.8,.05,0]).emitted,0)
  const deep=shot()
  deep(0,[-.5,-.17,0])
  assert.equal(deep(1,[.2,-.17,0]).emitted,0)
})

test('swept contact triggers without end contact and budgets never leak a queued burst',()=>{
  const run=shot({}, {maxParticles:4})
  run(0,[-2,0,0])
  const burst=run(1,[2,0,0])
  assert.equal(burst.emitted,4)
  assert.ok(burst.dropped>0)
  assert.equal(burst.particles.length,4)
  assert.ok(burst.particles.every(p=>p.age>0&&p.age<1/24))
  assert.deepEqual(run(2,[2,0,0],1),{particles:[],emitted:0,dropped:0})
})

test('material mapping, absolute world offset, disabled surface and prop input',()=>{
  for(const kind of ['soil','grass']) {
    const run=shot({surfaces:[{...surface,kind,bounds:[31,6,33,8],y:-2}]})
    run(0,[32,-1.5,7])
    const {particles}=run(1,[32,-1.92,7])
    assert.ok(particles.length>0)
    assert.ok(particles.every(p=>p.type===(kind==='soil'?'dust':'debris')&&p.position[1]>=-2&&p.position[0]>31))
  }
  const fx=createSpray({materials:[{surface:'other',type:'debris'}]})
  assert.equal(step(fx,0,0).emitted,0)
  const scene=createSystem({surfaces:[surface],probes:[{body:'b',id:'p',radius:.08}]})
  const bodyFx=createSpray()
  for(const tick of [0,1]) {
    const frame={tick,dt:1/24,bodies:[{id:'b',position:[0,tick ? .05 : .2,0]}]}
    const {events,channels:{environment}}=scene.step(frame)
    const out=bodyFx.step(frame,{...environment,events})
    assert.equal(out.emitted>0,!!tick)
  }
})

test('per-metre emission is independent of work fps, stable holds do not add dust',()=>{
  for(const fps of [24,60,144]) {
    const fx=createSpray({materials:[{surface:surface.id,type:'dust',impact:0,trail:17}]})
    let total=0
    for(let k=0;k<fps;k++) total+=step(fx,k,(k+1)/fps,1/fps).emitted
    assert.equal(total,17)
    assert.equal(step(fx,fps,1,1/fps,[0,0,0]).emitted,0)
  }
})

test('JSON snapshot restores trajectory, emission credit and RNG, replay after edit is exact',()=>{
  const config={seed:71,maxParticles:64,wind:[.3,0,0],materials:[{surface:surface.id,type:'dust',trail:17}]}
  const fx=createSpray(config)
  step(fx,0,.01)
  const s=JSON.parse(JSON.stringify(fx.snapshot()))
  const expected=step(fx,1,.11)
  const other=createSpray(config)
  other.restore(s)
  assert.deepEqual(step(other,1,.11),expected)
  other.restore(s)
  assert.notDeepEqual(step(other,1,.11,.05,[3,0,0]),expected)
  other.restore(s)
  assert.deepEqual(step(other,1,.11),expected)
  expected.particles[0].position.fill(99)
  assert.ok(step(fx,2,.13).particles.every(p=>p.position[0]<99))
  assert.throws(()=>fx.restore(createSpray({seed:0}).snapshot()))
  assert.throws(()=>step(fx,2,.13))
})

test('zero drag follows ballistic motion, gravity and age control removal',()=>{
  const fx=createSpray({materials:[{surface:surface.id,type:'droplet',drag:0,trail:0,impact:3}]})
  const out=step(fx,0,0,.01,[0,-2,0])
  const p=out.particles[0]
  const next=fx.step({tick:1,dt:.05},{contacts:[],surfaces:[]}).particles[0]
  assert.ok(Math.abs(next.position[1]-(p.position[1]+.05*p.velocity[1]-.5*9.81*.05**2))<1e-10)
  assert.ok(next.opacity<p.opacity)
  assert.equal(fx.step({tick:2,dt:1},{contacts:[],surfaces:[]}).particles.length,0)
  assert.throws(()=>createSpray({materials:[{surface:'x',type:'unknown'}]}))
  assert.throws(()=>createSpray({maxParticles:-1}))
})

test('system uses velocity of rotated contact point and restores the layer at a checkpoint',()=>{
  const scene=createSystem({surfaces:[surface],probes:[{body:'b',id:'rim',offset:[0,.15,0],radius:.05}],spray:{}})
  const f=(tick,q)=>({tick,dt:1/24,bodies:[{id:'b',position:[0,.12,0],rotation:q}]})
  scene.step(f(0,[0,0,0,1]))
  const before=scene.snapshot()
  const dip=f(1,[1,0,0,0])
  const out=scene.step(dip)
  assert.ok(out.channels.environment.spray.emitted>0)
  scene.restore(before)
  assert.equal(scene.step(f(1,[0,0,0,1])).channels.environment.spray.emitted,0)
  scene.restore(JSON.parse(JSON.stringify(before)))
  assert.deepEqual(scene.step(dip),out)
})

if(process.env.SPRAY_TAKES) test('offline take comparison, including every live particle',async()=>{
  const {open}=await import('node:fs/promises')
  const {join}=await import('node:path')
  const {createHash}=await import('node:crypto')
  const stats={}
  for(const key of ['original','bypass','undo']) {
    const file=await open(join(process.env.SPRAY_TAKES,key+'.ndjson'))
    const fx=createSpray({seed:37})
    const hash=createHash('sha256'), sums={}
    let count=0,peak=0,total=0,dropped=0
    try {
      for await(const line of file.readLines()) {
        const {frame,surfaces,contacts,edges}=JSON.parse(line)
        const result=fx.step(frame,{surfaces,contacts,events:edges})
        count++
        hash.update(JSON.stringify(result))
        for(const p of result.particles) if(p.age<frame.dt) {
          const id=p.type+':'+p.probe
          sums[id]=(sums[id]??0)+1
        }
        total+=result.emitted
        dropped+=result.dropped
        peak=Math.max(peak,result.particles.length)
      }
    } finally {await file.close()}
    stats[key]={count,total,dropped,peak,sums,digest:hash.digest('hex')}
  }
  assert.deepEqual(stats.original,stats.undo)
  assert.ok(stats.original.sums['droplet:Left']>0)
  assert.ok(!stats.bypass.sums['droplet:Left']&&!stats.bypass.sums['droplet:Right'])
  assert.ok(stats.bypass.sums['droplet:ball']>0)
  console.log(stats)
})
