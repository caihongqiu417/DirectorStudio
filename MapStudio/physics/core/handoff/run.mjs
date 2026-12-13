// A read-only integration test. Every run has a fresh evidence directory.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {resolve,join} from 'node:path'
import {createSession} from '../take.mjs'
import {loadScene} from '../../scene/index.mjs'
import {makeTimeline,measure} from './case.mjs'

const base=resolve(homedir(),'Documents/ZaojingReview/CinePhysics-1213')
const outputs=join(base,'core/handoff')
process.env.TEMP=process.env.TMP=join(outputs,'tmp')
await mkdir(process.env.TEMP,{recursive:true})
const out=await mkdtemp(join(outputs,'run-'))
const save=(name,data)=>writeFile(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'})
const sha=b=>createHash('sha256').update(b).digest('hex')
const repo=resolve(import.meta.dirname,'../../../..')
let sampleFile=join(base,'grasp/baseline.json')
const baseline=await readFile(sampleFile).catch(error=>{
  if(error.code!=='ENOENT')throw error
  // The same archive can also be read on a fresh machine without the
  // neighbour's evidence folder. Keep generated samples local to this run.
  execFileSync('python',['-B','-c','from readback import export,SOURCE\nexport(SOURCE,"baseline")'],{
    cwd:resolve(import.meta.dirname,'../../grasp'),
    env:{...process.env,MAP_DIST:out,OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1'}
  })
  sampleFile=join(out,'baseline.json')
  return readFile(sampleFile)
})
const custom=process.argv[2]&&JSON.parse(await readFile(process.argv[2],'utf8'))
const report={node:process.version,baselineSha256:sha(baseline),tests:[]}
console.log(out)

function validate(p){
  assert.equal(p.format,'cine/handoff-check@1')
  for(const key of ['intent','dynamics'])assert.equal(typeof p[key],'boolean')
  assert(p.massKg>0&&Number.isFinite(p.massKg))
  assert(Number.isSafeInteger(p.substeps)&&p.substeps>=1&&p.substeps<=32)
  assert(Array.isArray(p.offsetMetres)&&p.offsetMetres.length===3&&p.offsetMetres.every(Number.isFinite))
}

for(const [index,take] of JSON.parse(baseline).entries()){
  if(custom&&custom.source.name!==take.name)continue
  const sourceFile=join(repo,'Tools/Verification/PropRecast',take.name+'·双人交接.directorpack')
  const source={name:take.name,packSha256:sha(await readFile(sourceFile)),samplesSha256:sha(baseline)}
  const scene=await loadScene(sourceFile)
  const cue=scene.interactions.find(c=>c.kind==='handoff'&&c.body===take.rows[0].body.id)
  const body=scene.bodies.find(b=>b.id===cue.body)
  const primitives=scene.meshes[body.geometry].primitives.map(p=>({
    vertices:[...p.positions],triangles:[...p.indices],material:p.material
  }))
  const result={index,source,fps:scene.fps,length:scene.duration,cue,variants:{}}
  await save(index+'-geometry',{order:take.order,scale:body.scale,primitives,anchors:body.anchors})
  const initial=custom??{format:'cine/handoff-check@1',source,intent:true,dynamics:true,
    offsetMetres:[0,0,0],substeps:6,massKg:0.3}
  assert.deepEqual(initial.source,source)
  const session=createSession(initial,{validate})
  async function render(key,project){
    validate(project)
    const timeline=makeTimeline(scene,take,project)
    try{
      const sample=tick=>measure(timeline.at(tick),cue,take.rows[tick].body)
      const frames=take.rows.map((_,tick)=>sample(tick))
      const rewind=[cue.tick,0,cue.tick+1,timeline.length-1]
      for(const tick of rewind)assert.deepEqual(sample(tick),frames[tick],'seek mismatch '+key+' '+tick)
      const hash=sha(JSON.stringify(frames))
      const events=frames.flatMap(f=>f.events)
      const peakMm=Math.max(...frames.map(f=>f.deltaMm))
      result.variants[key]={hash,rewind,events,peakMm,atCue:frames[cue.tick],lastOwner:frames.at(-1).owner}
      console.log(take.name,key,events.map(e=>e.type+'@'+e.tick).join(' '),'peak',peakMm.toFixed(3),'mm')
      await save(index+'-'+key+'.project',project)
      await save(index+'-'+key+'.frames',frames)
      return frames
    }finally{timeline.dispose()}
  }

  if(custom)await render('preview',session.project)
  else{
    // The shot without physics is the geometric reference. No "check" data
    // from the archive is provided to the contact detector.
    const reference=await render('reference',{...initial,dynamics:false,substeps:1})
    await render('inferred',{...initial,dynamics:false,substeps:1,intent:false})
    await render('coarse',{...initial,substeps:1})
    const original=await render('original',session.project)
    const proposal={...session.project,offsetMetres:[0,0,.2]}
    const cancelled=session.propose(proposal)
    session.discard(cancelled.id)
    assert.throws(()=>session.approve(cancelled.id))
    const preview=session.propose(proposal)
    const moved=await render('moved',preview.project)
    assert.deepEqual(session.project,initial)
    assert.deepEqual(session.approve(preview.id),proposal)
    const reverse=session.undo()
    const undo=await render('undo',reverse.project)
    assert.deepEqual(session.project,proposal)
    assert.deepEqual(session.approve(reverse.id),initial)
    assert.deepEqual(original,undo)
    assert.equal(session.revision,2)
    assert(reference.every(f=>f.deltaMm<1e-4&&!f.solver))
    assert(moved.every(f=>!f.owner&&!f.solver&&Math.abs(f.deltaMm-200)<1e-4))
    assert(original.some(f=>f.solver))
    assert(original.every(f=>f.deltaMm<5))
    assert(original[cue.tick-1].owner===cue.giver.actor&&original[cue.tick].owner===cue.receiver.actor)
    assert(original.slice(cue.tick).every(f=>f.owner===cue.receiver.actor))
    assert.equal(result.variants.original.events.filter(e=>e.type==='grasp.transfer').length,1)
  }
  assert.equal(sha(await readFile(sourceFile)),source.packSha256)
  report.tests.push(result)
}
assert(report.tests.length,'No sampled take matches this project')
assert.equal(sha(await readFile(sampleFile)),report.baselineSha256)
await save('report',report)
console.log('PASS',out)
