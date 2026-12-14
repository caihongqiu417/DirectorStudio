import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {Quaternion} from 'three'
import {createTake,createSession} from '../../../index.mjs'
import {dist,rotate,sub,inv} from '../../../actors/math.mjs'
import {hash} from '../recheck/replay.mjs'
import {audit} from '../drive/audit.mjs'
import {optionsFor,tryStepFit} from './index.mjs'
import {supported,sides} from '../step/path.mjs'

const [root,input,previous]=process.argv.slice(2)
if(!root||!input)throw Error('需要独立输出目录和工作台镜头目录')
await mkdir(root,{recursive:true})
const dir=await mkdtemp(join(root,'run-'))
console.log(dir)
const read=async file=>JSON.parse(await readFile(file,'utf8'))
const save=async (name,value)=>{
  const f=join(dir,name+'.json')
  await writeFile(f,JSON.stringify(value))
  return read(f)
}

function compareMotion(a,b,id){
  assert.deepEqual(a.systems,b.systems)
  assert.deepEqual(a.metadata.levelWalk,b.metadata.levelWalk)
  const edits=[],prior={}
  let maxLocalMM=0,ankleDegrees=0,deltaDegrees=0
  for(const [tick,f] of a.frames.entries()){
    const old=f.actors.find(u=>u.id===id)
    const next=b.frames[tick].actors.find(u=>u.id===id)
    assert.deepEqual(old.joints.Pelvis,next.joints.Pelvis)
    for(const s of sides){
      const [thigh,knee,heel,toe]=['Thigh','Shin','Foot','Toes'].map(k=>s+k)
      assert.deepEqual(old.joints[thigh],next.joints[thigh])
      if(supported(a.metadata.grade.supports,tick,s)){
        for(const k of [thigh,knee,heel,toe]){
          assert.deepEqual(old.joints[k],next.joints[k])
          assert.deepEqual(old.rotations[k],next.rotations[k])
        }
      }
      const local=u=>rotate(inv(u.rotations[heel]),sub(u.joints[toe],u.joints[heel]))
      maxLocalMM=Math.max(maxLocalMM,dist(local(old),local(next))*1000)
      const ankle=u=>new Quaternion(...u.rotations[knee]).invert().multiply(new Quaternion(...u.rotations[heel])).normalize()
      const diff=ankle(old).invert().multiply(ankle(next))
      ankleDegrees=Math.max(ankleDegrees,180/Math.PI*diff.angleTo(new Quaternion()))
      if(prior[s])deltaDegrees=Math.max(deltaDegrees,180/Math.PI*diff.angleTo(prior[s]))
      prior[s]=diff
      const shift=k=>1000*dist(old.joints[k],next.joints[k])
      if(shift(heel)>1e-6)edits.push({tick,side:s,heelMM:shift(heel),toeMM:shift(toe),kneeMM:shift(knee)})
    }
  }
  assert.ok(maxLocalMM<1e-6)
  return {edits,maxLocalMM,ankleDegrees,deltaDegrees}
}

function timing(rows){
  const depth=rows.map(r=>Math.max(0,...r.feet.map(f=>-f.targetSole)))
  const ticks=threshold=>depth.flatMap((mm,t)=>mm>threshold?[t]:[])
  return {any:ticks(0),half:ticks(.5),one:ticks(1),five:ticks(5),
    sum:depth.reduce((a,b)=>a+b,0),squared:depth.reduce((a,b)=>a+b*b,0)}
}

const report={routes:[]}
for(const [index,name] of ['knee-0','knee-1','unchanged-2'].entries()){
  const file=join(input,name+'.take.json')
  const source=await read(file)
  const sourceHash=hash(source)
  const session=createSession(source)
  const [option]=optionsFor(source)
  const base=audit(source,{reverse:false})
  const start=performance.now()
  const answer=tryStepFit(source,option,createTake)
  const ms=performance.now()-start
  assert.equal(hash(session.project),sourceHash)
  const proposed=!!answer.project
  const proposal=proposed&&session.propose(answer.project)
  const reopened=await save(index+'-step.take',proposed?proposal.project:source)
  const motion=compareMotion(source,reopened,option.id)
  const fresh=audit(reopened)
  const before=base.result,after=fresh.result
  const adjustment=reopened.metadata.stepAdjustment
  const refs=previous?timing(await read(join(previous,index+'-step.trace.json'))):null
  const counts={before:timing(base.rows),previous:refs,after:timing(fresh.rows)}
  const pathMm=Math.max(...fresh.rows.map((f,t)=>1000*dist(f.center,base.rows[t].center)))
  const waveMm=Math.max(...fresh.rows.map((f,t)=>Math.abs(f.wave-base.rows[t].wave)))
  for(const k of ['gate','cloth','wet','boxWet'])assert.equal(after[k],before[k])
  for(const k of ['targetDrift','targetGap'])assert.equal(after.stance[k],before.stance[k])
  assert.ok(after.stance.heelDrift<=before.stance.heelDrift+.1&&after.stance.toeDrift<=before.stance.toeDrift+.1)
  assert.ok(after.footGround.value>=before.footGround.value-.01)
  if(proposed){
    assert.ok(counts.after.one.length<counts.before.one.length)
    assert.ok(after.targetSole.value>before.targetSole.value&&after.targetShin.value>=before.targetShin.value)
    assert.ok(after.actualShin.value>=before.actualShin.value-.1)
    assert.ok(waveMm<3&&pathMm<50)
    assert.equal(adjustment.after.over1,counts.after.one.length)
    session.approve(proposal.id)
    assert.equal(hash(session.project),hash(reopened))
    session.approve(session.undo().id)
    assert.equal(hash(session.project),sourceHash)
    assert.equal(hash(session.redo().project),hash(reopened))
  }else{
    assert.equal(index,2)
    assert.equal(hash(reopened),sourceHash)
    assert.equal(after.digest,before.digest)
  }
  const replay=audit(reopened,{reverse:false})
  assert.equal(after.digest,replay.result.digest)
  assert.equal(hash(await read(file)),sourceHash)
  await save(index+'-before.trace',base.rows)
  await save(index+'-step.trace',fresh.rows)
  report.routes.push({index,name,sourceHash,ms,before,after,proposed,note:answer.note,motion,counts,adjustment,pathMm,waveMm})
  console.log(index,answer.note,after.targetShin.value,waveMm,motion.ankleDegrees)
  await save('report',report)
}
report.verified=true
await save('report',report)
