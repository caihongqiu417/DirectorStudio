// Recheck the archived baseline only. The independent API does not need the old reports.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {auditTake} from './index.mjs'

const source=process.argv[2], dest=process.env.MAP_DIST
const read=name=>readFileSync(join(source,name+'.json'),'utf8')
const save=(name,value)=>writeFileSync(join(dest,name+'.json'),JSON.stringify(value,null,2),{flag:'wx'})
const sha=text=>createHash('sha256').update(text).digest('hex')
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)
const summary=[]
for (const name of ['original','high','low','raised','moved','pad','back','walk','jump','avoid','pass','undo']) {
  const input=read(name), original=JSON.parse(input), reference=JSON.parse(read(name+'.report'))
  const before=sha(JSON.stringify(original)), r=auditTake(original)
  assert.equal(before,sha(JSON.stringify(original)))
  assert.deepEqual(r,JSON.parse(JSON.stringify(r)))
  const {hz,stride,sourceFrames,frames,fps}=reference
  assert.deepEqual([frames,fps],[r.frames,r.fps])
  const sampling={hz,stride,sourceFrames,first:1,last:1+(frames-1)*stride}
  near(r.hip.leg,reference.hipTravel.meanLeg)
  for (const key of ['raw','solved']) near(r.hip[key].travel,reference.hipTravel[key])
  near(r.ground.solved.min.value,reference.minSole)
  near(r.ground.solved.apex.value,reference.airborne.value)
  assert.equal(r.ground.solved.plants.length,reference.plants.length)
  for (const [i,c] of reference.plants.entries()) {
    const a=r.ground.raw.plants[i], b=r.ground.solved.plants[i]
    assert.deepEqual([b.start,b.end,b.side],[c.start,c.end,c.side])
    near(a.heel.drift.value,c.rawDrift)
    near(b.heel.drift.value,c.drift)
    near(b.toe.drift.value,c.toeDrift)
    near(b.heel.max.value,c.heelLift)
  }
  for (const [joint,p] of Object.entries(reference.accelerationChange))
    near(r.motion[joint].acceleration.delta.value/fps**2,p.value)
  for (const box of r.boxes) {
    assert.equal(box.solved.checked,20*frames)
    assert.ok(box.solved.channelError.value<1e-7)
  }
  for (const ball of r.spheres) {
    near(ball.raw.min.value,reference.rawObstacleGap)
    near(ball.solved.min.value,reference.solvedObstacleGap)
    assert.ok(ball.compared)
    assert.ok(!r.issues.some(x=>x.type==='impactMismatch'||x.type==='missingImpact'))
  }
  const reportHash=sha(JSON.stringify(r))
  if (name==='undo') assert.equal(reportHash,summary[0].reportHash)
  const counts={}
  for (const v of r.issues) counts[v.type]=(counts[v.type]??0)+1
  summary.push({name,frames,fps,sampling,inputHash:sha(input),reportHash,counts})
  save(name+'.audit',{sampling,...r})
  console.log(name,frames,JSON.stringify(counts))
}
save('summary',summary)
