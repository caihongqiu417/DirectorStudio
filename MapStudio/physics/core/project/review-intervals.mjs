// Offline library assembly. No Unity runtime, performances or private
// archives are part of the SDK. Keep samples bound to their measured bytes.
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createTake,createSession} from '../../index.mjs'
import {skeleton} from './contact/prepare.mjs'
import {choices,choose} from './model.mjs'
import {fromPackage,savePackage} from './browser.mjs'
import {readPack,sha} from './pack.mjs'
import {inspectIntervals} from './intervals.mjs'
import {bake} from '../studio/bake.mjs'

const [studio,before,plans,capture,measured,after]=process.argv.slice(2)
const out=await mkdtemp(join(studio,'../intervals-'))
console.log(out)
const load=async(dir,key)=>JSON.parse(await readFile(join(dir,key+'.json'),'utf8'))
const save=(key,value)=>writeFile(join(out,key+'.json'),JSON.stringify(value),{flag:'wx'})
const world=p=>[-p.x,p.y,p.z]
const rotation=q=>[q.x,-q.y,-q.z,q.w]
const render=take=>bake(createTake(take),undefined,take)
const report=await load(studio,'report')
const run=await load(measured,'run'),reads=await load(capture,'report')
assert(run.nullGfx&&run.rewindChecked)

async function verify(source,index,signature){
  const session=createSession(source)
  const preview=session.propose(choose(source,choices(source)[index]))
  const cache=render(preview.project)
  await inspectIntervals(preview.project,cache)
  const copy=await savePackage(session.approve(preview.id),cache)
  assert.equal(await sha(copy),signature)
  const opened=await fromPackage(copy,'edit.directorpack',[source])
  const replay=render(opened.source)
  opened.validate(replay)
  await inspectIntervals(opened.source,replay)
  assert.deepEqual(cache.frames,replay.frames)
  const original=session.approve(session.undo().id)
  assert.equal(await sha(await savePackage(original,render(original))),source.native.signature)
  return cache
}
for(const entry of report.filter(r=>r.copy)){
  const tag=String(entry.i)
  const source=await load(studio,tag+'.original.take')
  const samples=source.native.samples,previous=samples[entry.choice]
  previous.sweep=await load(before,tag)
  const old=await verify(source,entry.choice,entry.copy)
  entry.linear=old.intervals
  if(old.intervals.issues){
    const prior=entry.choice
    const plan=await load(plans,tag+'.plan')
    const audit=await load(after,tag+'.audit')
    const pkg=await readPack(await readFile(join(plans,tag+'.directorpack')))
    const key=Object.keys(reads).find(k=>reads[k].sha===plan.copy)
    const label=Object.keys(run.inputs).find(k=>run.inputs[k]===plan.copy)
    assert.equal(plan.source,entry.copy)
    assert.equal(plan.copy,pkg.signature)
    assert.equal(audit.copy,plan.copy)
    assert.equal(audit.source,plan.source)
    assert(key&&label&&audit.propAndOtherHandsExact&&audit.rewindChecked)
    const frames=skeleton(await load(capture,key+'.unity'))
    const states=(await load(measured,label+'.states')).states
    const next=structuredClone(previous)
    next.crossing=plan.edits
    next.sweep=await load(after,tag)
    assert.equal(next.frames.length,states.length)
    assert.equal(frames.length,states.length)
    assert(next.sweep.rows.every(r=>!(r.pairs||r.handPairs||r.nextPairs||r.nextHandPairs||r.uncertain)))
    for(const [tick,f] of next.frames.entries()){
      const {row}=states[tick]
      assert.equal(row.tick,tick)
      for(const actor of f.actors){
        const joints=frames[tick].actors.find(a=>a.id===actor.id).joints
        actor.joints=joints
        for(const [side,hand] of Object.entries(actor.hands)){
          const h=row.hands.find(s=>s.actor===actor.id&&s.hand.toLowerCase()===side)
          hand.palm=world(h.palm)
          hand.wrist=world(h.wrist)
          hand.rotation=rotation(h.rotation)
          assert(Math.hypot(...joints[h.hand+'Hand'].map((v,i)=>v-hand.wrist[i]))<1e-5)
          for(const finger of Object.keys(hand.fingers)){
            const prefix=h.hand+finger[0].toUpperCase()+finger.slice(1)
            hand.fingers[finger]=[1,2,3].map(i=>joints[prefix+i]).filter(Boolean)
          }
        }
      }
    }
    samples.push(next)
    const choice=samples.length-1
    const cache=await verify(source,choice,plan.copy)
    assert(!cache.frames.some(f=>f.flags[5]))
    assert.equal(cache.intervals.issues,0)
    entry.crossing={prior,copy:entry.copy,changed:audit.changed,issues:old.frames.flatMap(f=>
      f.flags.flatMap((flag,lane)=>lane>=16&&flag?[{tick:f.tick,lane}]:[]))}
    entry.choice=choice
    entry.copy=plan.copy
    entry.linear=cache.intervals
    source.metadata.description='先试“双手避让”，点帧间标记检查靠近与收手。再试“帧间避让”，比较接收手的转动。'
  }
  await save(tag+'.original.take',source)
  console.log(tag,entry.linear,entry.crossing?.issues)
}
await save('dock.original.take',await load(studio,'dock.original.take'))
await save('report',report)
