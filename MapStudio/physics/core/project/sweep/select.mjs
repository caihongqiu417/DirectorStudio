import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {readPack,sha} from '../pack.mjs'
import {proposedBytes} from './candidate.mjs'

const base=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const output=join(base,'sweep')
const [checked,...trials]=process.argv.slice(2)
assert(/^check-[\w-]+$/.test(checked)&&trials.every(name=>/^trial-[\w-]+$/.test(name)))
const load=async(dir,name)=>JSON.parse(await readFile(join(output,dir,name+'.json'),'utf8'))
const out=await mkdtemp(join(output,'candidate-'))
console.log(out)
for(const i of [0,1]){
  const baseline=await load(checked,i)
  if(!baseline.events.length)continue
  const raw=await readFile(join(base,'review08',i+'-avoid.directorpack'))
  const before=await readPack(raw)
  assert.equal(before.signature,baseline.copy)
  const pool=[]
  for(const trial of trials){
    const label='early'+i
    const capture=await load(trial,'run')
    assert(capture.nullGfx&&capture.rewindChecked)
    assert.equal(capture.inputs[label],before.signature)
    for(const r of await load(trial,label+'.results')){
      if(!r.trial.key||r.flags||r.drift.wristDeg>8||r.drift.palmMm>6)continue
      if(r.trial.key.joints[0].joint!==r.trial.side+'Hand')continue
      const score=r.drift.wristDeg+r.drift.relativeDeg+r.drift.palmMm
      pool.push({score,r})
    }
  }
  const edits=[]
  for(const tick of new Set(baseline.events.map(e=>e.tick))){
    const best=pool.filter(x=>x.r.trial.ticks[0]===tick).sort((a,b)=>a.score-b.score)[0]
    assert(best,'没有保持整帧和帧间安全的候选')
    const {actor,side,key}=best.r.trial
    const cueId=before.doc.handoffs[0].id
    edits.push({actor,side,cueId,key})
    console.log(tick,best.r.trial.tag)
  }
  const plan={source:before.signature,edits}
  const archive=await proposedBytes(raw,plan)
  plan.copy=await sha(archive)
  await writeFile(join(out,i+'.directorpack'),archive,{flag:'wx'})
  await writeFile(join(out,i+'.plan.json'),JSON.stringify(plan),{flag:'wx'})
  console.log(i,plan.copy)
}
