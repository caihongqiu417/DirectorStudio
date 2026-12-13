import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {strict as assert} from 'node:assert'
import {createSystem,home} from './index.mjs'
import {counter,cabinet,sampleFrame,performer} from './takes.mjs'

const dir=resolve(home,'review')
mkdirSync(dir,{recursive:true})
const write=(name,data,pretty=false)=>writeFileSync(resolve(dir,name+'.json'),JSON.stringify(data,null,pretty?2:0))
const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const summary={}
function bake(name,take) {
  const system=createSystem(take.config)
  const frames=[], start=performance.now()
  try {
    for(let tick=0;tick<take.frames;tick++) {
      const sample=sampleFrame(take,tick), result=system.step(sample)
      const {channels:{rigid},bodies,events}=result
      const actors=take.actors.map(a=>performer(a,tick,rigid.proxies.find(p=>p.actor===a.id&&p.joint===a.joint)?.position))
      frames.push({tick,actors,bodies,events,rigid})
    }
  } finally {system.dispose()}
  const elapsed=performance.now()-start
  write(name+'.project',take,true)
  write(name+'.frames',frames)
  const late=frames.at(-1)
  const contacts=frames.flatMap(f=>f.rigid.contacts.filter(c=>c.atEnd).map(c=>({...c,tick:f.tick})))
  const worst=contacts.sort((a,b)=>a.distance-b.distance)[0]
  const changes=frames.flatMap(f=>f.events.filter(e=>e.type!=='rigid.separate'&&e.type!=='rigid.contact'))
  const chain=frames.flatMap(f=>f.events.filter(e=>e.type==='rigid.contact'&&
    (e.a.startsWith('tile')||e.a==='push')&&e.b.startsWith('tile')).map(e=>[e.tick,e.a,e.b]))
  const parcel=f=>f.bodies.find(b=>b.id==='parcel')
  summary[name]={frames:frames.length,fps:take.fps,ms:+elapsed.toFixed(1),sha256:digest(frames),changes,chain,
    fallen:late.bodies.filter(b=>b.id.startsWith('tile')&&Math.abs(b.rotation[2])>.4).length,
    parcel:parcel(late)&&{start:parcel(frames[0]).position,peakY:Math.max(...frames.map(f=>parcel(f).position[1])),
      end:parcel(late).position,load:late.rigid.supports.find(x=>x.body==='parcel')?.normalLoad},
    extremes:late.rigid.joints.map((j,i)=>({id:j.id,unit:j.unit,peak:Math.max(...frames.map(f=>f.rigid.joints[i].value)),
      end:j.value,drift:Math.max(...frames.map(f=>f.rigid.joints[i].drift))})),
    worst,maxAbsGripGap:Math.max(0,...frames.flatMap(f=>f.rigid.holds.map(h=>Math.abs(h.surfaceGap))))}
  console.log(name,summary[name].sha256.slice(0,10),summary[name].ms+'ms',changes.map(e=>e.type+'@'+e.tick).join(','))
}
if(process.argv[2]) {
  bake('custom',JSON.parse(readFileSync(process.argv[2],'utf8')))
} else {
  const edits=[]
  function preview(name,original,edit) {
    const undo=structuredClone(original), draft=structuredClone(original)
    edit(draft)
    bake(name,draft)
    edits.push({preview:name,original:digest(original),draft:digest(draft)})
    return undo
  }
  const a=counter()
  bake('counter',a)
  const restored=preview('shift',a,d=>{d.config.bodies.find(x=>x.id==='tile0').position[2]+=.216})
  const counterUndo=preview('mass',restored,d=>{d.config.bodies.find(x=>x.id==='parcel').mass=22})
  preview('tuningBefore',a,d=>{d.config.hz=120;d.config.contactHz=30;d.config.prediction=.02})
  bake('counterUndo',counterUndo)
  const b=cabinet()
  bake('cabinet',b)
  const cabinetUndo=preview('clear',b,d=>{for(const x of d.config.bodies.filter(x=>x.id.endsWith('Stop'))) x.position[2]-=1.25})
  bake('cabinetUndo',cabinetUndo)
  assert.equal(summary.counter.sha256,summary.counterUndo.sha256)
  assert.equal(summary.cabinet.sha256,summary.cabinetUndo.sha256)
  write('edits',edits,true)
}
write(process.argv[2]?'custom-report':'report',summary,true)
