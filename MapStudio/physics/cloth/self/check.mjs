// 用真实主求解器烘焙开关对照，并从 JSON 快照重算后半段。
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createSystem } from '../index.mjs'
import { material } from '../material.mjs'
import { createContacts } from './index.mjs'
import { demo } from './demo.mjs'

function layers(split) {
  function grid(id,profile,pinRows) {
    const vertices=[],triangles=[],pins=[]
    for (const [x,y] of profile) {
      const k=vertices.length
      vertices.push([x,y,-0.22],[x,y,0.22])
      if (k) triangles.push([k-2,k-1,k],[k-1,k+1,k])
      if (k<2*pinRows) pins.push({index:k},{index:k+1})
    }
    return {id,kind:'cloth',vertices,triangles,pins,radius:0.02,damping:4,bendCompliance:0.3}
  }
  const start=[-0.45,-0.15,0.15,0.45],lower=start.map(x=>[x,0.9]),upper=start.reverse().map(x=>[x,1.14])
  const items=split ? [grid('base',lower,4),grid('flap',upper,1)] : [grid('fold',lower.concat(upper),5)]
  const config={items,hz:240,iterations:5,groundY:0,selfCollision:true}
  const frames=Array.from({length:36},(_,tick)=>({tick,time:tick/30,dt:1/30,actors:[],bodies:[],events:[]}))
  return {config,frames}
}

function mirror() {
  const shot=demo()
  for (const m of shot.config.items) {
    for (const p of m.vertices) p[0]*=-1
    for (const {offset} of m.pins) if (offset) offset[0]*=-1
  }
  return shot
}

function freeze(x) {
  if (x && typeof x==='object') {
    for (const v of Object.values(x)) freeze(v)
    Object.freeze(x)
  }
}

function run({config,frames},selfCollision) {
  const data={...config,selfCollision}, make=()=>createSystem(data,{createContacts})
  const system=make(), items=config.items.map(material), contacts=createContacts(config.items)
  const restart=frames.length>>1, raw=[],trace=[],times=[]
  let saved
  for (const f of frames) {
    if (f.tick===restart) saved=JSON.parse(JSON.stringify(system.snapshot()))
    const start=performance.now(),out=system.step(f).channels.cloth
    times.push(performance.now()-start)
    raw.push(out)
    const x=out.items.map((it,i)=>items[i].x=it.vertices)
    const measured=contacts.measure(items)
    if (selfCollision) assert.deepEqual(measured,out.selfCollision)
    else assert.equal(out.selfCollision,undefined)
    for (const {metrics} of out.items) assert.equal(metrics.pinError,0)
    assert.ok(x.flat(2).every(Number.isFinite))
    trace.push({tick:f.tick,x,measured})
  }
  const replay=make()
  replay.restore(saved)
  for (const f of frames.slice(restart)) assert.deepEqual(replay.step(f).channels.cloth,raw[f.tick])
  function summary(mode) {
    const hits=trace.filter(t=>t.measured[mode].touching)
    const peak=hits.reduce((p,t)=>t.measured[mode].penetration>(p?.measured[mode].penetration??-1)?t:p,null)
    return {count:hits.length,first:hits[0]?.tick,last:hits.at(-1)?.tick,peakFrame:peak?.tick,
      mm:(peak?.measured[mode].penetration??0)*1000}
  }
  const x=trace.at(-1).x,finalY=x.length===3?[x[0][17][1],x[2][12][1]]:[x.at(-1).at(-1)[1]]
  const count=frames.length
  const stats={count,restart,finalY,self:summary('self'),inter:summary('inter'),
    meanMs:times.reduce((a,b)=>a+b,0)/count,p95Ms:times.sort((a,b)=>a-b)[Math.ceil(count*0.95)-1]}
  return {stats,trace}
}

const report={node:process.version,platform:process.platform,arch:process.arch}
for (const [name,shot] of Object.entries({demo:demo(),mirror:mirror(),fold:layers(false),layers:layers(true)})) {
  freeze(shot)
  const on=run(shot,true),off=run(shot,false)
  for (const [i,y] of on.stats.finalY.entries()) assert.ok(y-off.stats.finalY[i]>0.3)
  for (const key of ['self','inter']) {
    if ((key==='self' && name==='layers') || (key==='inter' && name==='fold')) continue
    assert.ok(on.stats[key].count>0 && on.stats[key].mm<0.1)
    assert.ok(off.stats[key].mm>20)
  }
  report[name]={on:on.stats,off:off.stats}
  writeFileSync(join(process.env.MAP_DIST,name+'.json'),JSON.stringify({...shot,on:on.trace,off:off.trace}))
}
const text=JSON.stringify(report,null,2)
writeFileSync(join(process.env.MAP_DIST,'summary.json'),text)
console.log(text)
