import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {forViewport} from '../../studio/bake.mjs'
import {bytesOf,sha} from '../pack.mjs'
import {exportScene} from '../terrain/scene.mjs'
import {inspect,signature} from '../../grade/recouple/index.mjs'
import {onGrade} from '../../grade/recouple/ground.mjs'
import assert from 'node:assert/strict'

// Only the diagnostic harness names the offline fixtures. No import to a shared project.
const [home,run,group,extra,surface,mode]=process.argv.slice(2)
assert([run,group,extra,surface].every(x=>/^[\w-]+$/.test(x))&&mode==='--rehearsal',
  '仅供独立播放器排练核对，不得写入成片')
const pick=(dir,name)=>readFile(resolve(home,dir,name+'.json')).then(b=>JSON.parse(b))
const baseline='grade/recouple/'+run,diagnosis='project/recouplecheck/'+group
const report=await pick(baseline,'report'),index=await pick(diagnosis,'index')
const original=await pick(baseline,'original.take')
assert.equal(await signature(original),report.source)
const cases=[]
for(const name of ['original','forward','swing']){
  const solo=name==='swing'
  const dir=solo?'grade/recouple/'+extra:baseline
  const file=dir+'/'+name+'.take.json'
  const input=await readFile(resolve(home,file))
  const project=JSON.parse(input),raw=await pick(dir,name)
  const audit=solo?await pick('project/recouplecheck/'+surface,'summary'):await pick(diagnosis,name)
  const review=await inspect({project,raw},audit,solo?undefined:index[name])
  assert.equal(review.previewOnly,true)
  assert(review.issues.length>0)
  if(name!=='original'){
    assert.equal(review.directSeparatedSteps,0)
    const {options,feedback}=project.metadata.recouple
    const recomputed=onGrade(original,report.plan,options,feedback)
    assert.equal(await signature(recomputed.take),raw.source)
  }
  assert.deepEqual(project.systems,original.systems)
  assert.equal(project.fps,original.fps)
  assert.equal(project.frames.length,original.frames.length)
  cases.push({name,file,project,raw,digest:await sha(input),review})
}
const area=join(home,'project/recouplehost')
await mkdir(area,{recursive:true})
const out=await mkdtemp(join(area,'build-'))
console.log(out)
const {geometry,extras}=original.metadata.port
const {actor,crate,gate}=extras
const props=[...geometry.map(p=>p.id),...extras.trial.filter(id=>original.systems.scene.scene.bodies.some(b=>b.id===id))]
const centre=original.frames[Math.floor(original.frames.length/2)].actors.find(a=>a.id===actor).joints.Pelvis
const manifest=[]
for(const [i,{name,file,project,raw,digest,review}] of cases.entries()){
  const label=i+'-'+(i?'after':'before')
  const {plan,archive,panels}=await exportScene(project,{actor,props,centre,labels:project.metadata.labels,
    shoeProxies:original.systems.rigid.proxies,version:'诊断试拍 · '+name+' · 仍有穿插',
    colors:{[crate]:[.84,.42,.09],[gate]:[.22,.48,.41]}},take=>createTake(forViewport(take)))
  assert.equal(plan.duration,raw.frames.length)
  assert.equal(plan.actor,raw.id)
  assert.equal(raw.boxId,crate)
  const input=bytesOf(plan)
  const data=Buffer.concat(panels.map(p=>Buffer.from(new Float32Array(p.frames.flat()).buffer)))
  for(const [ext,bytes] of [['.plan.json',input],['.surface.bin',data],['.directorpack',archive]])
    await writeFile(join(out,label+ext),bytes,{flag:'wx'})
  manifest.push({name,label,file,digest,proof:await signature(raw),review,crate,plan:await sha(input),
    surface:await sha(data),pack:await sha(archive)})
  console.log(name,plan.duration,plan.panels.length,archive.length,data.length,review.issues)
}
await writeFile(join(out,'report.json'),JSON.stringify(manifest,null,2),{flag:'wx'})
