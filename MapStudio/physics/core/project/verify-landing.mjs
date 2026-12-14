// Compare a preview and undo with two independently opened native copies.
// Use the ordinary Player for production-format skeleton/prop readback.
// The auxiliary CPU mesh pass checks all four hands throughout the take.
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {Quaternion} from 'three'
import R from '@dimforge/rapier3d-compat'
import {createTake,createSession} from '../../index.mjs'
import {bake} from '../studio/bake.mjs'
import {readPack,sha} from './pack.mjs'
import {choose,choices} from './model.mjs'
import {savePackage} from './browser.mjs'
import {surfaceLanding,minimum} from './landing/surface.mjs'

const [source,trial,capture,skin,audit]=process.argv.slice(2)
const output=await mkdtemp(join(trial,'../player-'))
console.log(output)
await R.init()
const read=async (dir,key)=>JSON.parse(await readFile(join(dir,key+'.json'),'utf8'))
const native=await read(capture,'report')
const coverage=await read(skin,'run')
assert(coverage.nullGfx&&coverage.rewindChecked&&!coverage.track)
assert.equal((await read(audit,'run')).stage,skin.replaceAll('\\','/').split('/').filter(Boolean).at(-1))
const render=(take,overrides)=>bake(createTake(take,overrides),undefined,take)
const summary=[]
const shots=(await read(source,'report')).filter(r=>r.copy)
assert.deepEqual(shots.map(r=>r.i),[0,1])
for(const item of shots){
  const i=item.i
  const base=await read(source,i+'.original.take')
  const baseline=choose(base,choices(base)[item.choice])
  const session=createSession(baseline)
  const setup=surfaceLanding(baseline,R,{hz:480,hull:'exact'})
  const pending=session.propose(setup.project)
  const {points,floorY,id}=setup
  const cache=render(pending.project,setup.overrides)
  const saved=await savePackage(session.approve(pending.id),cache)
  const copy=await readPack(saved)
  assert.equal(copy.signature,coverage.inputs[i])
  assert.equal(await sha(await readFile(join(skin,i+'.directorpack'))),copy.signature)
  assert.equal(native[2*i].sha,item.copy)
  assert.equal(native[2*i+1].sha,copy.signature)
  const after=await read(capture,(2*i+1)+'.unity')
  const original=await read(capture,(2*i)+'.unity')
  assert.deepEqual(after.actors,original.actors)
  const prop=after.props.find(v=>v.id===id)
  const old=original.props.find(v=>v.id===id)
  const steps=await read(trial,i+'-exact480')
  assert.equal(steps.hash,copy.signature)
  assert.equal(steps.hz,480)
  assert.equal(steps.first.tick,steps.samples.find(s=>s.impulse>0)?.tick)
  assert(Math.abs(steps.first.gapMm)<.11&&steps.min.gapMm>=-1.04)
  assert.equal(steps.frames.length,after.duration)
  const intervals=await read(audit,i+'.sweep')
  assert.equal(intervals.length,after.duration-1)
  assert(intervals.every((r,t)=>r.tick===t&&!r.rows.length))
  let maxPositionMm=0,maxDegrees=0,maxHeightErrorMm=0
  const gaps=[]
  const player=createTake(pending.project,setup.overrides)
  try{
    for(const tick of Array.from({length:after.duration},(_,t)=>t).reverse()){
      const p=prop.positions[tick],r=prop.rotations[tick]
      const position=[-p.x,p.y,p.z],q=new Quaternion(r.x,-r.y,-r.z,r.w).normalize()
      const pose=cache.frames[tick].meshPoses.find(p=>p.id===id)
      const seek=player.at(tick).bodies.find(b=>b.id===id)
      assert.deepEqual(seek.position,pose.position)
      assert.deepEqual(seek.rotation,pose.rotation)
      if(tick<steps.release){
        for(const key of ['positions','rotations','scales'])assert.deepEqual(prop[key][tick],old[key][tick])
        continue
      }
      const gap=minimum(points,position,q.toArray(),floorY)
      gaps.push({tick,gap})
      maxPositionMm=Math.max(maxPositionMm,1000*Math.hypot(...position.map((v,k)=>v-pose.position[k])))
      maxDegrees=Math.max(maxDegrees,q.angleTo(new Quaternion(...pose.rotation).normalize())*180/Math.PI)
      maxHeightErrorMm=Math.max(maxHeightErrorMm,Math.abs(gap-steps.frames[tick].gapMm))
    }
  }finally{player.dispose()}
  assert(maxPositionMm<.001&&maxDegrees<.001&&maxHeightErrorMm<.001)
  const undo=session.approve(session.undo().id)
  assert.equal(await sha(await savePackage(undo,render(undo))),item.copy)
  const result={i,copy:copy.signature,original:item.copy,frames:after.duration,
    atImpact:gaps.find(r=>r.tick===steps.first.tick),firstStepMm:steps.first.gapMm,
    minimumStepMm:steps.min.gapMm,maxPositionMm,maxDegrees,maxHeightErrorMm,
    undo:true,rewind:true,actorExact:true,intervals:intervals.length}
  console.log(result)
  summary.push(result)
  await writeFile(join(output,i+'-landing.directorpack'),saved,{flag:'wx'})
}
await writeFile(join(output,'report.json'),JSON.stringify(summary,null,2),{flag:'wx'})
