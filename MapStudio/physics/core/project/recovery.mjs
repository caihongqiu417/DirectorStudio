// Verify a second, receiver-only correction. Pass 1 writes a private sample
// for the Player. Pass 2 requires exact agreement with its independently
// measured geometry before making the correction available to the UI.
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createTake,createSession} from '../../index.mjs'
import {skeleton} from './contact/prepare.mjs'
import {choices,choose} from './model.mjs'
import {fromPackage,savePackage} from './browser.mjs'
import {readPack,sha} from './pack.mjs'
import {bake} from '../studio/bake.mjs'

const [studio,correction,tag,capture,measurement,audit]=process.argv.slice(2)
const out=await mkdtemp(join(studio,'../recovery-'))
console.log(out)
const load=async (dir,file)=>JSON.parse(await readFile(join(dir,file+'.json'),'utf8'))
const save=(file,obj)=>writeFile(join(out,file+'.json'),JSON.stringify(obj),{flag:'wx'})
const render=take=>bake(createTake(take),undefined,take)
const world=p=>[-p.x,p.y,p.z]
const rotation=q=>[q.x,-q.y,-q.z,q.w]
const report=await load(studio,'report')
const plan=await load(correction,tag+'.plan')
const entry=report.find(row=>row.copy===plan.source)
assert(entry,'No matching approved approach')
const prior=await readPack(await readFile(join(correction,tag+'.directorpack')))
assert.equal(prior.signature,plan.copy)
const key=entry.i+'.original.take'
const source=await load(studio,key),samples=source.native.samples
const previous=choose(source,choices(source)[entry.choice])
const reference=await savePackage(previous,render(previous))
assert.equal(await sha(reference),entry.copy)
const candidate=structuredClone(samples[entry.choice])
candidate.withdraw=plan.edits
samples.push(candidate)
const option=choices(source).at(-1)
const experiment=choose(source,option)
const trial=await savePackage(experiment,render(experiment))
const packed=await readPack(trial)
assert.deepEqual(packed.doc,prior.doc)
for(const [path,digest] of prior.hashes)if(path!=='project.director')assert.equal(packed.hashes.get(path),digest)
await writeFile(join(out,'readback.directorpack'),trial,{flag:'wx'})
if(!capture){
  console.log('Read only. Run contact/sample.py on readback.directorpack and verify all hand surfaces before UI approval.')
}else{
  const checksum=await load(capture,'report')
  assert.equal(checksum[0].sha,packed.signature)
  const frames=skeleton(await load(capture,'0.unity'))
  const measured=await load(measurement,'run')
  assert(measured.nullGfx&&measured.rewindChecked&&Object.values(measured.inputs).includes(plan.copy))
  const states=(await load(measurement,tag+'-after.states')).states
  const origin=(await load(measurement,tag+'-before.states')).states
  assert.equal(states.length,candidate.frames.length)
  const affected=new Set(plan.edits.map(e=>e.actor+'|'+e.side))
  const audited=await load(audit,tag)
  assert.equal(audited.source,plan.source)
  assert.equal(audited.copy,plan.copy)
  assert(audited.propAndThreeOtherHandsExact&&audited.rewindExact&&audited.releaseTailMeshDeltaMm<.001)
  assert.equal(audited.after.length,states.length)
  const changed=[]
  for(const [t,f] of candidate.frames.entries()){
    const after=states[t].row,before=origin[t].row
    assert.equal(after.tick,t)
    for(const name of ['position','rotation','owner','scale'])assert.deepEqual(after[name],before[name])
    const surface=audited.after[t]
    assert.equal(surface.row.tick,t)
    const hands=surface.row.hands.map(({elbow,elbowAngle,...sample})=>sample)
    assert.deepEqual({...surface.row,hands},after)
    assert.equal(surface.pairs,0)
    assert(Object.values(surface.handPairs).every(count=>count===0))
    f.channels.surfaces={pairs:0,handPairs:0}
    for(const a of f.actors){
      const joints=frames[t].actors.find(b=>a.id===b.id).joints
      a.joints=joints
      for(const [side,h] of Object.entries(a.hands)){
        const sample=after.hands.find(r=>r.actor===a.id&&r.hand.toLowerCase()===side)
        const old=before.hands.find(r=>r.actor===a.id&&r.hand===sample.hand)
        if(JSON.stringify(old)!==JSON.stringify(sample)){
          assert(affected.has(a.id+'|'+sample.hand))
          assert(t>prior.doc.handoffs.find(c=>c.id===source.native.link).frame&&t<candidate.start)
          changed.push(t)
        }
        h.palm=world(sample.palm)
        h.wrist=world(sample.wrist)
        h.rotation=rotation(sample.rotation)
        assert(Math.hypot(...joints[sample.hand+'Hand'].map((x,i)=>x-h.wrist[i]))<1e-5)
        for(const digit of Object.keys(h.fingers)){
          const k=sample.hand+digit[0].toUpperCase()+digit.slice(1)
          h.fingers[digit]=[1,2,3].map(j=>joints[k+j]).filter(Boolean)
        }
      }
    }
  }
  assert(changed.length)
  source.metadata.description='可试“双手避让”。先调整持物姿势，再让接方收手。切换“持物避让”可复核仅修正前段时的手部相交。'
  const session=createSession(source)
  const pending=session.propose(choose(source,option))
  const cache=render(pending.project)
  assert(!cache.frames.some(f=>f.flags[5]))
  const approved=await savePackage(session.approve(pending.id),cache)
  assert.equal(await sha(approved),packed.signature)
  for(const [copy,late] of [[reference,false],[approved,true]]){
    const opened=await fromPackage(copy,'copy.directorpack',[source])
    opened.validate(render(opened.source))
    assert.equal(!!opened.source.native.active.withdraw,late)
  }
  assert.equal(await sha(await savePackage(session.approve(session.undo().id),render(source))),source.native.signature)
  Object.assign(entry,{prior:entry.copy,priorChoice:entry.choice,copy:packed.signature,flags:[],choice:option.index,changed})
  await save('report',report)
  await save(key,source)
  for(const row of report.filter(r=>r.copy&&r!==entry)){
    const file=row.i+'.original.take'
    await save(file,await load(studio,file))
  }
  await save('dock.original.take',await load(studio,'dock.original.take'))
  console.log(entry)
}
