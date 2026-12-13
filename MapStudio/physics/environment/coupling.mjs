// Optional smoke test of the adjacent rigid module, independent of the playblast.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createSystem} from './index.mjs'
import {createTimeline} from '../core/index.mjs'
if(!process.env.MAP_DIST) throw Error('set MAP_DIST to the isolated output directory')
process.env.RIGID_HOME??=process.env.MAP_DIST
const rigid=await import('../rigid/index.mjs')

function drop(mass,feedback,fps) {
  const radius=.1
  const rigidSystem=rigid.createSystem({hz:144,bodies:[
    {id:'base',mode:'fixed',position:[0,-.65,0],shape:{type:'box',size:[2,.1,2]}},
    {id:'float',position:[0,.47,0],shape:{type:'sphere',radius},mass}
  ]})
  const water=createSystem({probes:[{body:'float',id:'p',radius,mass}],
    surfaces:[{kind:'water',id:'basin',bounds:[-1,-1,1,1],depth:.6,drag:1.2}]})
  const trace=[]
  const environment=feedback?water:{...water,step(frame){
    const output=water.step(frame)
    output.channels.environment.impulses=[]
    return output
  }}
  const timeline=createTimeline({fps,length:fps*8,systems:{rigid:rigidSystem,environment},dynamicIds:['float']})
  try {
    for(let tick=0;tick<fps*8;tick++) {
      const {bodies,channels:{environment:e}}=timeline.at(tick)
      const body=bodies.find(b=>b.id==='float')
      trace.push({tick,y:body.position[1],vy:body.velocity[1],buoyancy:e.contacts[0]?.buoyancy??0})
    }
    const check=tick=>assert.equal(timeline.at(tick).bodies.find(b=>b.id==='float').position[1],trace[tick].y)
    check(fps+3)
    check(2*fps+1)
  } finally {timeline.dispose()}
  const tail=trace.slice(-fps)
  const mean=k=>tail.reduce((s,t)=>s+t[k],0)/tail.length
  return {mass,feedback,fps,finalMeanY:mean('y'),finalMeanN:mean('buoyancy'),weight:9.81*mass,
    peakSpeedLastSecond:Math.max(...tail.map(t=>Math.abs(t.vy))),trace}
}
const runs=[drop(1.8,true,24),drop(1.8,false,24),drop(6,true,24),drop(1.8,true,144)]
writeFileSync(join(process.env.MAP_DIST,'coupling.json'),JSON.stringify(runs))
console.table(runs.map(({trace,...result})=>result))
const [light,off,heavy,reference]=runs
for(const sample of [light,reference]) {
  assert.ok(Math.abs(sample.finalMeanN-sample.weight)<.25)
  assert.ok(sample.finalMeanY>0 && sample.finalMeanY<.03)
  assert.ok(sample.peakSpeedLastSecond<.3)
}
assert.ok(Math.abs(off.finalMeanY+.5)<.003 && Math.abs(heavy.finalMeanY+.5)<.003)
