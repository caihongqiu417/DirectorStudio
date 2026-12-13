import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {Group} from 'three'
import {out} from './build.mjs'
import {rigModule,gltf} from './rig.mjs'
import {record} from './measure.mjs'
const load=async file=>JSON.parse(await readFile(join(out,file+'.json')))
const project=JSON.parse(await readFile('contrib/performance/timing.skillproject'))
const miss=JSON.parse(await readFile('contrib/performance/miss.skillproject'))
const maximum=(rows,k)=>Math.max(...rows.map(r=>r[k]))
const drift=(rows,s)=>{
  const x='soleX_'+s,z='soleZ_'+s
  return Math.max(...rows.map(r=>Math.hypot(r[x]-rows[0][x],r[z]-rows[0][z])))*1000
}
function windowStats({rows,stats},s,version){
  const bias=(s.power-1)*2
  const first=Math.ceil(s.release*(.46+.03*bias)*30)
  const last=Math.floor((s.release+(s.count-1)*s.interval+s.recovery*(.4+.03*bias))*30)
  const leap=s.action==='leap'
  const airStart=version==='before'?9:12,airEnd=version==='before'?38:33
  const l=leap?[rows.slice(0,airStart+1),rows.slice(airEnd,53)]:[rows]
  const r=leap?l:[rows.slice(first,last+1)]
  const peak=['hipZ','shoulderZ','elbowZ','handZ'].map(k=>{
    const d=rows.slice(1,Math.ceil(s.release*30)+1).map((r,i)=>r[k]-rows[i][k])
    return d.indexOf(Math.max(...d))+1
  })
  const maxSlide=Math.max(...l.map(part=>drift(part,'l')),...r.map(part=>drift(part,'r')))
  const lastFrames=rows.slice(-2)
  return {maxSlide,peak,intoIdle:Math.max(drift(lastFrames,'l'),drift(lastFrames,'r')),
    maxHeight:1000*Math.max(maximum(l.flat(),'low_l'),maximum(r.flat(),'low_r')),
    left:Math.max(...l.map(part=>drift(part,'l'))),right:Math.max(...r.map(part=>drift(part,'r'))),
    handY:[9,16,27,39].map(f=>rows[f].handY),hipY:[9,16,27,39].map(f=>rows[f].hipY),
    arc:stats.arc,hipTravel:stats.hipTravel,propSpeed:stats.propSpeed,peakStep:maximum(rows,'low_r'),
    wristPeak:Math.max(stats.turn_l,stats.turn_r)}
}
const study=JSON.parse(await readFile('contrib/performance/study.skillproject'))
const measurements={}
for(const version of ['before','after']){
  const {rigActor,HeldProps,projectSchema}=await rigModule(version)
  projectSchema.parse(project);projectSchema.parse(miss)
  const actor=rigActor('astral',await gltf('astral')),held=new HeldProps(new Group())
  const metrics=await load(version+'-metrics')
  for(const [key,rec] of Object.entries(metrics)){
    const s=study.skills.find(s=>key.endsWith(s.action))
    measurements[version+'-'+key]=windowStats(rec,s,version)
  }
  for(const s of project.skills.slice(0,2)){
    const result=record(actor,held,s)
    const key=version+'-'+s.power
    await writeFile(join(out,key+'.json'),JSON.stringify(result))
    measurements[key]=windowStats(result,s,version)
  }
  held.dispose();actor.dispose()
}
const shots=await load('timing')
assert.equal(shots.length,600)
for(let i=0;i<8;i++){
  const cut=shots.slice(i*75,i*75+75)
  const first=cut.find(r=>r.contacts.length)
  assert.equal(first.f,27)
  assert.equal(first.contacts[0].target,i<6?2:-1)
  assert.equal(maximum(cut,'layers'),i===4||i===5?2:0)
}
for(const [key,m] of Object.entries(measurements)){
  if(key.startsWith('after'))assert.ok(m.maxSlide<3,key+' sole drift '+m.maxSlide)
  console.log(key,JSON.stringify(m,(_,v)=>typeof v==='number'?+v.toFixed(3):v))
}
await writeFile(join(out,'audit.json'),JSON.stringify(measurements,null,2))
