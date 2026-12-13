import assert from 'node:assert/strict'
import { test } from 'node:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTimeline } from '../../core/index.mjs'
import { createSystem } from '../index.mjs'
import { material } from '../material.mjs'
import { add, sub, norm, mul, cross } from '../contact.mjs'
import { createCoupling } from './index.mjs'
import { demo } from './demo.mjs'

const solve=config=>createSystem(config,{createCoupling})
const copy=v=>JSON.parse(JSON.stringify(v))
const near=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
const dt=1/30
const save=(name,data)=>{
  if (process.argv.includes('--report')) writeFileSync(join(process.env.MAP_DIST,name+'.json'),JSON.stringify(data))
}

// 首轮结构投影时绳还在原位，两端各 1 kg。用单轮的解析值排除隔帧反馈。
function free() {
  return {hz:30,iterations:1,gravity:[0,0,0],items:[{
    id:'line',kind:'rope',vertices:[[0,0,0],[1,0,0]],density:2,damping:0
  }],coupling:{bodies:[{id:'ball',radius:0.1,mass:3,position:[0,0,0],velocity:[-1,0,0]}],
    attachments:[{item:'line',index:0,body:'ball'}]}}
}

test('first substep shares impulse by inverse mass and compliance',()=>{
  for (const [mass,alpha,enabled] of [[3,0,true],[1,0,true],[3,0.6,true],[3,0,false]]) {
    const config=free(), c=config.coupling
    c.enabled=enabled
    c.bodies[0].mass=mass
    c.attachments[0].compliance=alpha*dt*dt
    const s=solve(config), out=s.step({dt}), cloth=out.channels.cloth
    const impulse=enabled ? 1/(1+1/mass+alpha) : 0
    assert.equal(cloth.substeps,1)
    near(s.snapshot().items[0].v[0][0],-impulse)
    near(out.bodies[0].velocity[0],-1+impulse/mass)
    near(cloth.coupling.attachments[0].impulse[0],impulse)
    near(cloth.coupling.peakForce,impulse/dt)
    near(cloth.coupling.maxError,alpha*dt*impulse)
  }
})

test('off-centre coupling reacts to rotation, retains free spin and normalizes xyzw',()=>{
  const config=free(), b=config.coupling.bodies[0]
  b.position=[0,-b.radius,0]
  b.rotation=[0,0,0,2]
  config.coupling.attachments[0].offset=[0,b.radius,0]
  const s=solve(config), out=s.step({dt}), sphere=out.bodies[0]
  const invI=2.5/(b.mass*b.radius**2), impulse=1/(1+1/b.mass+b.radius**2*invI)
  near(sphere.angularVelocity[2],-b.radius*impulse*invI)
  near(Math.hypot(...sphere.rotation),1)
  near(out.channels.cloth.coupling.attachments[0].anchor[0],
    sphere.position[0]-b.radius*Math.sin(sphere.angularVelocity[2]*dt))
  b.angularVelocity=[0,3,0]
  config.coupling.enabled=false
  const spin=solve(config)
  let result
  for (let i=0;i<30;i++) result=spin.step({dt}).bodies[0]
  near(result.rotation[1],Math.sin(1.5))
  near(result.rotation[3],Math.cos(1.5))
})

test('isolated rope and cloth conserve total linear momentum over 180 frames',()=>{
  const report=[]
  for (const kind of ['rope','cloth']) for (const hz of [240,480]) {
    const config=free(), b=config.coupling.bodies[0], item=config.items[0]
    Object.assign(config,{hz,iterations:8})
    Object.assign(b,{position:[0,-0.1,0],velocity:[-0.32,0.14,0.21],mass:0.4})
    config.coupling.attachments[0].offset=[0,0.1,0]
    Object.assign(item,{kind,vertices:[[0,0,0],[0.3,0,0],[0.25,0.3,0.2]],triangles:[[0,1,2]]})
    const inv=material(item).inv, s=solve(config)
    const sum=points=>points.reduce((p,x,i)=>add(p,mul(x,1/inv[i])),[0,0,0])
    const p0=mul(b.velocity,b.mass), x0=add(mul(b.position,b.mass),sum(item.vertices))
    const mass=b.mass+inv.reduce((v,w)=>v+1/w,0)
    const angular0=cross(b.position,p0), inertia=0.4*b.mass*b.radius**2
    let prior=p0, drift=0, com=0, balance=0, transferred=0, angular=0
    for (let i=1;i<=180;i++) {
      const out=s.step({dt}), r=out.bodies[0], soft=s.snapshot().items[0]
      const p=mul(r.velocity,r.mass), x=add(mul(r.position,r.mass),sum(soft.x))
      const reaction=out.channels.cloth.coupling.attachments[0].impulse
      drift=Math.max(drift,norm(sub(add(p,sum(soft.v)),p0)))
      com=Math.max(com,norm(sub(x,add(x0,mul(p0,i*dt))))/mass)
      balance=Math.max(balance,norm(sub(sub(p,prior),reaction)))
      transferred=Math.max(transferred,norm(sub(p,p0)))
      const rigidL=add(cross(r.position,p),mul(r.angularVelocity,inertia))
      const softL=sum(soft.x.map((point,j)=>cross(point,soft.v[j])))
      angular=Math.max(angular,norm(sub(add(rigidL,softL),angular0)))
      near(Math.hypot(...r.rotation),1)
      prior=p
    }
    assert.ok(transferred>0.01)
    for (const error of [drift,com,balance]) near(error,0,1e-8)
    if (hz===480) assert.ok(angular<report.at(-1).maxAngularError)
    report.push({kind,hz,frames:180,dt,initialMomentum:p0,maxMomentumError:drift,
      maxCOMError:com,maxImpulseError:balance,maxTransfer:transferred,
      initialAngularMomentum:angular0,maxAngularError:angular,relativeAngularError:angular/norm(angular0)})
  }
  save('momentum',report)
})

test('invalid or fixed attachments rejected, restore validates before replacing state',()=>{
  for (const edit of [
    c=>{c.items[0].pins=[{index:0}]},
    c=>{c.coupling.bodies[0].mass=0},
    c=>{c.coupling.bodies[0].rotation=[0,0,0,0]},
    c=>{c.coupling.attachments[0].item='missing'},
    c=>{c.coupling.attachments[0].index=-1},
    c=>{c.coupling.attachments.push(c.coupling.attachments[0])}
  ]) {
    const config=free()
    edit(config)
    assert.throws(()=>solve(config),/cloth:/)
  }
  const config=free(), pair=createCoupling(config,config.items.map(material))
  const initial=pair.snapshot(), invalid=copy(initial)
  invalid.bodies[0].position[0]=42
  invalid.impulses[0]=null
  assert.throws(()=>pair.restore(invalid))
  assert.deepEqual(pair.snapshot(),initial)
  pair.output().bodies[0].position[0]=99
  assert.deepEqual(pair.snapshot(),initial)
  config.coupling.enabled=false
  assert.throws(()=>createCoupling(config,config.items.map(material)).restore(initial))
})

test('editable demo, disconnect and mass edit, JSON replay and timeline seeks',()=>{
  const project=copy(demo()), {frames}=project
  assert.equal(frames.length,162)
  const results={}, summary={}
  for (const name of ['original','disconnected','heavy']) {
    const config=copy(project.config), rows=[]
    if (name==='disconnected') config.coupling.enabled=false
    if (name==='heavy') config.coupling.bodies[0].mass*=2
    const s=solve(config), replay=solve(config)
    results[name]=frames.map((f,i)=>{
      assert.equal(f.dt,dt)
      if (i===63) replay.restore(copy(s.snapshot()))
      const out=s.step(f), {items,coupling:c}=out.channels.cloth, b=out.bodies[0]
      if (i>=63) assert.deepEqual(replay.step(f),out)
      assert.ok(b.position[1]>=b.radius-1e-10)
      for (const m of items) near(m.metrics.pinError,0)
      const stretch=Math.max(...items.map(m=>m.metrics.maxStretch))
      rows.push({tick:i,y:b.position[1],spin:norm(b.angularVelocity),gap:c.maxError,force:c.peakForce,stretch})
      return out
    })
    const peak=k=>rows.reduce((a,b)=>a[k]>=b[k]?a:b)
    summary[name]={mass:config.coupling.bodies[0].mass,enabled:config.coupling.enabled,
      peaks:Object.fromEntries(['y','spin','gap','force','stretch'].map(k=>[k,{tick:peak(k).tick,value:peak(k)[k]}])),
      groundFrame:rows.find(r=>r.y<=config.coupling.bodies[0].radius+1e-10)?.tick??null,
      restoredFrames:frames.length-63,rows}
  }
  assert.ok(summary.original.peaks.y.value>0.8 && summary.original.peaks.gap.value<0.0001)
  assert.ok(summary.original.peaks.stretch.value<0.01 && summary.original.peaks.spin.value>1)
  assert.equal(summary.disconnected.groundFrame,7)
  assert.equal(summary.disconnected.peaks.force.value,0)
  assert.ok(summary.heavy.peaks.force.value>summary.original.peaks.force.value)
  const mid=take=>results[take][75].channels.cloth.items[0].vertices[5]
  summary.ropeMidpointChangeF75=norm(sub(mid('heavy'),mid('original')))
  assert.ok(summary.ropeMidpointChangeF75>0.001)
  const tl=createTimeline({fps:30,length:frames.length,systems:{cloth:solve(project.config)},sample:i=>frames[i]})
  summary.seeks=[69,161,75,62,0,120,31]
  for (const i of summary.seeks) {
    const f=tl.at(i)
    assert.deepEqual(f.bodies,results.original[i].bodies)
    assert.deepEqual(f.channels.cloth,results.original[i].channels.cloth)
  }
  tl.dispose()
  save('demo',project)
  save('results',summary)
  save('track',results.original)
})
