import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {Quaternion} from 'three'
import {createTake,createSession} from '../../../index.mjs'
import {dist,sub,inv,rotate} from '../../../actors/math.mjs'
import {hash} from '../recheck/replay.mjs'
import {audit} from '../drive/audit.mjs'
import {supported} from './path.mjs'
import {optionsFor,tryStep} from './index.mjs'

const [root,dir]=process.argv.slice(2)
if(!root||!dir)throw Error('需要独立输出目录和工作台保存的三个镜头')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'run-'))
console.log(out)
const load=async p=>JSON.parse(await readFile(p,'utf8'))
const save=async (name,obj)=>{
  const path=join(out,name+'.json')
  await writeFile(path,JSON.stringify(obj))
  return load(path)
}

function inspect(a,b,id){
  assert.deepEqual(a.systems,b.systems)
  assert.deepEqual(a.metadata.levelWalk,b.metadata.levelWalk)
  const supports=a.metadata.grade.supports
  const peak={heelMM:0,toeMM:0,kneeMM:0,localMM:0,angleDeg:0,deltaDeg:0}
  const prev={},edits=[]
  for(const [tick,input] of a.frames.entries()){
    const first=input.actors.find(v=>v.id===id)
    const next=b.frames[tick].actors.find(v=>v.id===id)
    assert.deepEqual(first.joints.Pelvis,next.joints.Pelvis)
    for(const side of ['Left','Right']){
      const [thigh,knee,heel,toe]=['Thigh','Shin','Foot','Toes'].map(n=>side+n)
      const old=first.joints,now=next.joints
      assert.deepEqual(old[thigh],now[thigh])
      const changed=dist(old[heel],now[heel])>1e-8
      if(changed)edits.push([tick,side])
      if(supported(supports,tick,side)){
        for(const k of [thigh,knee,heel,toe]){
          assert.deepEqual(now[k],old[k])
          assert.deepEqual(next.rotations[k],first.rotations[k])
        }
      }
      const local=v=>rotate(inv(v.rotations[heel]),sub(v.joints[toe],v.joints[heel]))
      const ankle=v=>new Quaternion(...v.rotations[knee]).invert().multiply(new Quaternion(...v.rotations[heel])).normalize()
      const delta=ankle(first).invert().multiply(ankle(next))
      const degrees=q=>q.angleTo(delta)*180/Math.PI
      const metrics={heelMM:1000*dist(old[heel],now[heel]),toeMM:1000*dist(old[toe],now[toe]),
        kneeMM:1000*dist(old[knee],now[knee]),localMM:1000*dist(local(first),local(next)),
        angleDeg:degrees(new Quaternion()),deltaDeg:prev[side]?degrees(prev[side]):0}
      prev[side]=delta
      for(const k in peak)peak[k]=Math.max(peak[k],metrics[k])
    }
  }
  assert.ok(peak.localMM<1e-6)
  return {edits,peak}
}

const report={routes:[]}
for(const [index,name] of ['knee-0','knee-1','unchanged-2'].entries()){
  const path=join(dir,name+'.take.json')
  const source=await load(path),sourceHash=hash(source)
  const [option]=optionsFor(source)
  assert.ok(option)
  const session=createSession(source)
  const before=audit(source,{reverse:false})
  const start=performance.now()
  const result=tryStep(source,option,createTake)
  const ms=performance.now()-start
  assert.equal(hash(session.project),sourceHash)
  const offer=result.project&&session.propose(result.project)
  if(!offer)assert.equal(index,2)
  const reopened=await save(index+'-step.take',offer?.project??source)
  const motion=inspect(source,reopened,option.id)
  const after=audit(reopened)
  const a=before.result,b=after.result
  if(offer){
    session.approve(offer.id)
    assert.equal(hash(session.project),hash(reopened))
    const check=reopened.metadata.stepAdjustment
    assert.ok(Math.abs(b.targetSole.value+check.after.sole.depth)<1e-7)
    assert.ok(b.targetSole.value>a.targetSole.value&&b.targetShin.value>=a.targetShin.value)
    assert.ok(b.stance.toeDrift<=a.stance.toeDrift+.1)
    assert.ok(b.footGround.value>=a.footGround.value-.01)
    session.approve(session.undo().id)
    assert.equal(hash(session.project),sourceHash)
    assert.equal(hash(session.redo().project),hash(reopened))
  }else assert.equal(hash(reopened),sourceHash)
  for(const k of ['targetGap','targetDrift'])assert.equal(a.stance[k],b.stance[k])
  for(const k of ['cloth','gate','wet'])assert.equal(a[k],b[k])
  const replay=audit(reopened,{reverse:false})
  assert.equal(b.digest,replay.result.digest)
  assert.equal(hash(await load(path)),sourceHash)
  const waveDeltaMM=Math.max(...after.rows.map((row,t)=>Math.abs(row.wave-before.rows[t].wave)))
  const pathMM=Math.max(...after.rows.map((row,t)=>1000*dist(row.center,before.rows[t].center)))
  const data={index,name,ms,sourceHash,note:result.note,proposed:!!offer,motion,
    before:a,after:b,pathMM,waveDeltaMM,adjustment:reopened.metadata.stepAdjustment}
  report.routes.push(data)
  await save(index+'-before.trace',before.rows)
  await save(index+'-step.trace',after.rows)
  await save('report',report)
  console.log(index,result.note,JSON.stringify(motion.peak))
}
report.verified=true
await save('report',report)
