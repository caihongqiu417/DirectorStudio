// Optional display pass. The simulation and editable take keep their new box path.
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {capture,poseStats} from './measure.mjs'
import {motionCandidate,planPlacement} from './index.mjs'
import {hash} from '../recheck/replay.mjs'

const [input,dir]=process.argv.slice(2)
const load=async f=>JSON.parse(await readFile(f,'utf8'))
const previous=await load(join(dir,'report.json'))
assert.ok(previous.verified)
const out=await mkdtemp(join(dir,'sync-'))
console.log(out)
const save=async (name,data)=>{
  const p=join(out,name+'.json')
  await writeFile(p,JSON.stringify(data))
  return load(p)
}
const report={routes:[]}
for(const {index,selected,source} of previous.routes){
  const take=await load(join(dir,index+'-placement.take.json'))
  const old=await load(join(input,index+'-feedback.take.json'))
  assert.equal(hash(old),source)
  const {id,boxId,radii,fps}=await load(join(dir,index+'-display.json'))
  const opts={id,boxId,radii,fps,contactSlackMM:.5,maxShiftMM:19}
  const samples=capture(take,opts,selected)
  const layer=await save(index+'-sync',planPlacement(samples,opts))
  const {probes,summary}=capture(take,opts,selected,layer)
  const geometry=motionCandidate(take,layer)
  const fromOriginal=poseStats(old,geometry,id),fromSolved=poseStats(take,geometry,id)
  assert.ok(fromSolved.kneeMM<=layer.opts.maxShiftMM&&fromSolved.deltaMM<=layer.opts.stepMM)
  for(const p of probes){
    assert.ok(p.after>=Math.min(p.before,0)-1e-6)
    if(p.impulse>1e-7)assert.ok(p.after<=Math.max(0,p.before)+opts.contactSlackMM+1e-6)
  }
  const released=probes.filter(p=>!p.touch&&p.impulse>1e-7)
  const detached=released.reduce((a,b)=>a==null||b.after>a.after?b:a,null)
  const row={index,fromOriginal,fromSolved,summary,endedInsideFrame:released.length,detached}
  report.routes.push(row)
  await save(index+'-sync.trace',probes)
  console.log(index,summary.before.before,summary.after.after,summary.largestSeparationMM,released.length,detached?.after)
}
report.verified=true
await save('report',report)
