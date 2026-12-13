import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {auditTake} from './index.mjs'

function take(n=7) {
  const pose={Pelvis:[0,1,0],Spine:[0,1.1,0],Chest:[0,1.3,0],Neck:[0,1.5,0],Head:[0,1.7,0]}
  const contacts=[]
  for (const [s,x] of [['Left',-.1],['Right',.1]]) {
    const points={Thigh:[x,.9,0],Shin:[x,.5,0],Foot:[x,.08,0],Toes:[x,.035,.15],
      UpperArm:[2*x,1.4,0],Forearm:[3*x,1.1,0],Hand:[4*x,.8,0]}
    for (const [k,p] of Object.entries(points)) pose[s+k]=p
    contacts.push({kind:'foot',side:s,start:0,end:n-1})
  }
  const raw=Array.from({length:n},()=>structuredClone(pose))
  const actors=structuredClone(raw).map(joints=>({id:'a',joints}))
  return {fps:30,raw,actors,config:{tracks:{a:{contacts}}}}
}

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b)
const has=(r,type,tick)=>assert.ok(r.issues.some(v=>v.type===type&&v.tick===tick),type+' at '+tick)

test('stationary sequence is clean, deterministic and read only',()=>{
  const t=take(), copy=structuredClone(t)
  const r=auditTake(t)
  assert.deepEqual(r.issues,[])
  assert.deepEqual(t,copy)
  assert.deepEqual(JSON.parse(JSON.stringify(r)),auditTake(t))
  assert.equal(auditTake(take(1)).motion.LeftShin.speed.solved,null)
  assert.equal(auditTake(take(2)).motion.LeftShin.acceleration.delta,null)
})

test('inject foot slip, toe penetration, floating plant and hip displacement',()=>{
  const t=take()
  t.actors[1].joints.LeftFoot[0]+=.02
  t.actors[2].joints.RightToes[1]-=.015
  for (const p of Object.values(t.actors[3].joints)) p[1]+=.13
  for (const k of ['Pelvis','LeftThigh','RightThigh']) t.actors[4].joints[k][2]+=.2
  const r=auditTake(t)
  for (const [i,k] of ['footSlip','belowFloor','floatingPlant','hipOffset'].entries()) has(r,k,i+1)
  near(r.ground.solved.plants[0].heel.slip.value,.02)
  near(r.ground.solved.airborne[0].apex.value,.13)
  near(r.hip.solved.travel,.4)
  near(r.hip.raw.travel,0)
  t.config.floor=null
  assert.equal(auditTake(t).ground,null)
})

test('toe pivot does not count as heel slip',()=>{
  const t=take(), p=t.actors[3].joints.LeftFoot
  p[1]+=.04
  p[2]=.15-Math.sqrt(.15**2+.045**2-.085**2)
  const r=auditTake(t), {heel,toe}=r.ground.solved.plants[0]
  assert.ok(heel.drift.value>.01)
  near(heel.slip.value+toe.slip.value,0)
  assert.ok(!r.issues.some(v=>v.type==='footSlip'))
})

test('inject knee and elbow pops and stretch at the pelvis, scale derivatives with fps',()=>{
  const t=take()
  t.actors[3].joints.LeftShin[2]=.12
  t.actors[3].joints.RightForearm[2]=-.12
  t.actors[5].joints.Pelvis[1]+=.025
  const r=auditTake(t)
  for (const key of ['LeftShin','RightForearm']) {
    assert.ok(r.issues.some(v=>v.type==='bendChange'&&v.joint===key&&v.tick===3))
    near(r.motion[key].speed.solved.value,3.6)
    near(r.motion[key].acceleration.delta.value,216)
  }
  has(r,'boneChange',5)
  assert.equal(r.bones.LeftThigh.error.tick,5)
  t.fps=60
  near(auditTake(t).motion.LeftShin.acceleration.solved.value,864)
})

test('finite rotated box, closest capsule interior, false channel, late hand separation',()=>{
  const t=take(), p=[-.4,.665,0], h=[.1,.1,.15]
  t.config.surfaces=[{id:'b',position:p,halfExtents:h,rotation:[0,Math.SQRT1_2,0,Math.SQRT1_2]}]
  t.config.tracks.a.contacts.push({kind:'hand',side:'Left',body:'b',start:1,end:3,anchor:[0,.135,0]})
  t.events=[]
  t.channels=[{clearances:[{bodyId:'b',gaps:{LeftHand:1}}]}]
  t.actors[5].joints.LeftHand=[-.23,.790,0]
  t.actors[6].joints.LeftForearm=[-.8,.665,0]
  t.actors[6].joints.LeftHand=[0,.665,0]
  const r=auditTake(t),box=r.boxes[0]
  has(r,'clearanceMismatch',0)
  has(r,'stillNearAtRelease',4)
  has(r,'missingRelease',4)
  has(r,'boxOverlap',6)
  near(box.solved.byPart.LeftForearm.value,-.034)
  assert.equal(box.supports[0].solved.release.firstClear,6)
  const edge=box.solved.byPart.LeftHand
  assert.equal(edge.tick,5)
  near(edge.value,Math.hypot(.02,.025)-.035)
})

test('box edge has a rounded exclusion zone and detects a between-frame crossing',()=>{
  const t=take(2)
  t.config.surfaces=[{id:'b',position:[0,.8,0],halfExtents:[.1,.1,.1]}]
  t.actors[1].joints.LeftHand=[.4,.8,0]
  const r=auditTake(t)
  assert.ok(r.boxes[0].solved.sweptOnly.some(h=>h.part==='LeftHand'&&h.tick===1))
  for (const a of t.actors) a.joints.LeftHand=[.13,.93,0]
  near(auditTake(t).boxes[0].solved.byPart.LeftHand.value,Math.hypot(.03,.03)-.035)
})

test('both sphere endpoints clear, one entry and no phantom event on a near miss',()=>{
  const t=take(2)
  t.config.obstacles=[{id:'x',radius:.1}]
  t.bodies=[-1,1].map(z=>[{id:'x',position:[0,1.3,z]}])
  t.events=[]
  const r=auditTake(t), e=r.spheres[0].raw.entries[0]
  assert.equal(e.sweptOnly,true)
  near(e.fraction,.375)
  near(e.exitFraction,.625)
  near(e.closest.value,-.25)
  near(e.speed,60)
  has(r,'missingImpact',1)
  t.events.push({...e,type:'actor.impact',actorId:'a',bodyId:'x',fraction:.9})
  has(auditTake(t),'impactMismatch',1)
  for (const bodies of t.bodies) bodies[0].position[1]=1.550001
  assert.deepEqual(auditTake(t).spheres[0].raw.entries,[])
})

test('reject bad rate, missing point, corrupt joint and invalid ranges',()=>{
  assert.throws(()=>auditTake({...take(),fps:0}),/fps/)
  const t=take()
  delete t.raw[2].LeftToes
  assert.throws(()=>auditTake(t),/raw\[2\].LeftToes/)
  const v=take()
  v.actors[3].joints.Pelvis[1]=NaN
  assert.throws(()=>auditTake(v),/actors\[3\].Pelvis/)
  assert.throws(()=>auditTake(take(),{limits:{typo:.01}}),/limit/)
  const u=take()
  u.config.tracks.a.contacts[0].end=7
  assert.throws(()=>auditTake(u),/range/)
})

if (process.env.AUDIT_SOURCE) test('inject faults in memory into archived high and pass',()=>{
  const read=name=>JSON.parse(readFileSync(join(process.env.AUDIT_SOURCE,name+'.json'),'utf8'))
  const high=read('high')
  const before=auditTake(high)
  assert.equal(before.boxes[0].solved.nearEdge.tick,73)
  assert.equal(before.boxes[0].supports.find(v=>v.side==='Right').solved.release.firstClear,74)
  assert.equal(before.issues.filter(v=>v.type==='footSlip').length,0)
  high.actors[100].joints.RightToes[0]+=.05
  high.actors[60].joints.RightHand[1]+=.03
  const after=auditTake(high)
  has(after,'footSlip',100)
  has(after,'missedSupport',60)
  has(after,'clearanceMismatch',60)
  const pass=read('pass')
  const r=auditTake(pass)
  assert.ok(r.spheres[0].raw.entries.some(v=>v.tick===161&&v.probe==='right'&&v.sweptOnly))
  pass.events=pass.events.filter(e=>e.type!=='actor.impact'||e.tick!==161)
  has(auditTake(pass),'missingImpact',161)
})
