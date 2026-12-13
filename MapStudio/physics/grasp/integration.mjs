// Optional CPU integration tests with the adjacent scene and rigid modules.
import {loadScene,sampleScene} from '../scene/index.mjs'
import {createSystem as createRigid} from '../rigid/index.mjs'
import {createSystem,sceneGrips,rigidCommands} from './index.mjs'
import {dist} from './geometry.mjs'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const dir=process.env.MAP_DIST
const samples=JSON.parse(fs.readFileSync(path.join(dir,'baseline.json')))
const report={scene:[],rigid:[]}
for(const take of samples){
  const scene=await loadScene('Evidence/PropRecastVerified/'+take.name+'.director')
  const system=createSystem()
  let maxDelta=0
  const events=[]
  for(const [tick,row] of take.rows.entries()){
    const sample=sampleScene(scene,tick,undefined,[row.body])
    const body=sample.bodies.find(b=>b.id===row.body.id)
    for(const g of sceneGrips(body,sample.channels.scene.interactions)){
      const target=row.body.grips.find(t=>t.id===g.id)
      maxDelta=Math.max(maxDelta,dist(target.position,g.position))
    }
    const {actors}=row
    events.push(...system.step({...sample,dt:1/take.fps,actors}).events)
  }
  assert.ok(maxDelta<1e-6)
  assert.equal(events.filter(e=>e.type==='grasp.transfer').length,1)
  report.scene.push({name:take.name,maxDelta,events})
}

const table={id:'table',position:[0,.25,0],mode:'fixed',shape:{type:'box',size:[2,.10,2]}}
const box={id:'box',mass:.30,position:[0,.35,0],rotation:[0,0,0,1],shape:{type:'box',size:[.1,.1,.1]}}
const grips=[{id:'side1',position:[-.05,0,0]},{id:'side2',position:[.05,0,0]}]
const proxies=[{actor:'A',joint:'RightHand',id:'a',radius:.015},{actor:'B',joint:'LeftHand',id:'b',radius:.015}]
const proxyFor=(id,side)=>proxies.find(p=>p.actor===id&&p.joint.toLowerCase()===side+'hand')?.id
const rigid=createRigid({bodies:[table,box],proxies})
const system=createSystem({proxyMap:{A:{right:'a'},B:{left:'b'}}})
const ramp=(t,a,b)=>Math.min(1,Math.max(0,(t-a)/(b-a)))
let previous=box, feedback=[]
try {
  for(let tick=0;tick<70;tick++){
    const lift=.35+.2*ramp(tick,5,19)
    const approach=.15*(1-ramp(tick,17,24))
    const rise=.55+.08*ramp(tick,34,43)
    const withdraw=.2*ramp(tick,32,40)
    const exit=.2*ramp(tick,45,49)
    const actors=[{id:'A',joints:{RightHand:[-.07-withdraw,lift,0]},
      hands:{right:{palm:[-.05-withdraw,lift,0],closure:tick<31?.9:.1}}},
      {id:'B',joints:{LeftHand:[.07+approach+exit,rise,0]},
        hands:{left:{palm:[.05+approach+exit,rise,0],closure:tick<45?.85:.1}}}]
    const frame={tick,dt:1/24,time:tick/24,actors,bodies:[{...previous,grips}],events:feedback}
    const g=system.step(frame)
    const commands=g.events.filter(e=>e.type.startsWith('rigid.'))
    assert.deepEqual(commands,rigidCommands(g.events,proxyFor))
    const out=rigid.step({...frame,events:g.events,channels:g.channels})
    previous=out.bodies.find(b=>b.id===box.id)
    feedback=out.events
    report.rigid.push({tick,commands,grasp:g.events.filter(e=>e.type.startsWith('grasp.')),
      events:feedback,box:previous,holds:out.channels.rigid.holds,proxies:out.channels.rigid.proxies})
  }
} finally {
  rigid.dispose()
}
fs.writeFileSync(path.join(dir,'integration.json'),JSON.stringify(report,null,2))
const sequence=report.rigid.flatMap(f=>f.commands.map(c=>[f.tick,c.type,c.proxy]))
console.log('Scene grip deltas (m)',report.scene.map(t=>t.maxDelta))
console.log('Rigid commands',sequence)
console.log('Rigid peak and final y (m)',Math.max(...report.rigid.map(r=>r.box.position[1])),previous.position[1])
assert.deepEqual(sequence.map(s=>s.slice(1)),[['rigid.grab','a'],['rigid.release','a'],['rigid.grab','b'],['rigid.release','b']])
assert.equal(report.rigid.flatMap(r=>r.events).filter(e=>e.type==='rigid.grabbed').length,2)
assert.ok(report.rigid[43].box.position[1]>.60 && Math.abs(previous.position[1]-.35)<.01)
