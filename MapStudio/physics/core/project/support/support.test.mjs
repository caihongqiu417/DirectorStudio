import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {planSupport,confirmPreview,rotate} from './index.mjs'
import {openSupport} from './verified.mjs'
import {fixture} from './capture.mjs'
import {measure} from './run.mjs'

const root=process.env.SUPPORT_PROJECT
const subtract=(a,b)=>a.map((v,j)=>v-b[j])
const distance=(a,b)=>Math.hypot(...subtract(a,b))
const near=(p,q,tol=1e-8)=>assert.ok(distance(p,q)<tol,JSON.stringify([p,q]))
const opposite=s=>s==='left'?'right':'left'
const flip=k=>k.replace(/^(Left|Right)/,t=>t==='Left'?'Right':'Left')
const transform=([x,y,z])=>[2.5-x,y+.43,z-6.7]
function mirror(clip) {
  const copy=structuredClone(clip)
  for(const f of copy.frames) for(const a of f.actors.reverse()) {
    a.id='swap-'+a.id
    a.joints=Object.fromEntries(Object.entries(a.joints).map(([key,v])=>[flip(key),transform(v)]))
    a.hands=Object.fromEntries(Object.entries(a.hands).map(([side,h])=>{
      const [x,y,z,w]=h.rotation
      return [opposite(side),{wrist:transform(h.wrist),palm:transform(h.palm),rotation:[x,-y,-z,w],
        fingers:Object.fromEntries(Object.entries(h.fingers).map(([f,l])=>[f,l.map(transform)]))}]
    }))
  }
  return copy
}
const reversed=clip=>({...clip,frames:clip.frames.toReversed().map((r,tick)=>({...r,tick}))})
const hand={mode:'hand',side:'right'}, foot={mode:'foot',side:'left'}
function exercise(id) {
  const {input,binding}=fixture(root,id)
  const {reference,edited,actor,interval}=input
  const get=(clip,t,name=actor)=>clip.frames[t].actors.find(a=>a.id===name)
  const name='swap-'+actor
  const transformed={actor:name,interval,reference:mirror(reference),edited:mirror(edited)}
  const reverse={actor,interval:interval.toReversed().map(t=>edited.duration-t-1),
    reference:reversed(reference),edited:reversed(edited)}
  for (const mode of [hand,foot]) {
    const values=[{...input,...mode},{...transformed,...mode,side:opposite(mode.side)},{...reverse,...mode}]
    const [plan,mirrored,rewound]=values.map(x=>planSupport(x))
    const [a,b,c]=[plan,mirrored,rewound].map((x,i)=>confirmPreview(values[i],JSON.parse(JSON.stringify(x)),'preview'))
    assert.ok(a.previewOnly)
    const chain=mode===hand?['RightShoulder','RightUpperArm','RightForearm','RightHand','RightMiddle1']:
      ['LeftThigh','LeftShin','LeftFoot','LeftToes']
    for (const row of plan.frames) {
      const t=row.tick, original=get(edited,t), current=get(a,t)
      for (const [k,p] of Object.entries(current.joints)) {
        near(transform(p),get(b,t,name).joints[flip(k)])
        near(p,get(c,edited.duration-1-t).joints[k])
        if (!row.patch?.joints[k]) assert.deepEqual(p,original.joints[k])
      }
      for(let j=1;j<chain.length;j++) {
        const u=chain[j-1],v=chain[j], q=row.patch?.rotations[u]
        const dir=x=>subtract(x.joints[v],x.joints[u])
        near(dir(current),q?rotate(q,dir(original)):dir(original))
      }
      assert.deepEqual(current.hands.left,original.hands.left)
      assert.deepEqual(a.frames[t].actors.filter(x=>x.id!==actor),edited.frames[t].actors.filter(x=>x.id!==actor))
      if(t<=interval[0]||t>=interval[1]) assert.deepEqual(a.frames[t],edited.frames[t])
      if(mode===hand) {
        near(transform(current.hands.right.palm),get(b,t,name).hands.left.palm)
        near(current.hands.right.palm,get(reference,t).hands.right.palm)
        near(current.hands.right.wrist,get(reference,t).hands.right.wrist,1e-6)
      }
    }
  }
  const {report:r,clips}=measure(root,id)
  assert.deepEqual(clips.follow.frames,edited.frames)
  assert.deepEqual(clips.support.frames,edited.frames)
  assert.deepEqual(r.spans,[[24,26],[34,35]])
  assert.deepEqual(r.plantedSupport,[[24,35]])
  assert.ok(r.settled.horizontalMm.value>3 && r.settled.solvedHorizontalMm.value<.001)
  assert.ok(r.maximum.frontMm.tick===28 && r.maximum.heightAboveRestMm.value>25)
  assert.ok(r.maximum.rearMm.value<.001 && r.maximum.referenceStepMm.value>90)
  assert.ok(r.inertial.extraMotion.heldFoot.acceleration.value<r.inertial.extraMotion.foot.acceleration.value)
  assert.ok(r.inertial.footMotion.foot.acceleration.value<r.inertial.footMotion.edited.acceleration.value)
  assert.ok(r.maximum.shortMm.value>1 && r.maximum.solvedPalmMm.value<.001 && r.maximum.shoulderDeg.value<2)
  assert.ok(r.assumedAnchor.lockRows.every(row=>row.fixedMm<.001))
  assert.ok(r.maximum.fixedPalmMm.value>200 && r.rejected.issues.length>0)
  assert.deepEqual(fixture(root,id).input,input)
  assert.deepEqual(binding,r.binding)
}

for (const id of [0,1]) {
  test('实测 '+id+'，世界换位、镜像换手、轨迹倒序、骨长、撤销和惯性',()=>exercise(id))
  test('实测 '+id+'，失配的证据、指令、作品与篡改的逐帧结果均拒绝',async()=>{
    const {input,binding}=fixture(root,id)
    const original=readFileSync(join(root,'anglecapture/run-mocat580',id+'.actors.json'))
    const edited=readFileSync(join(root,'retreat/world-1opy8km6',id+'.actors.json'))
    await assert.rejects(openSupport(binding,edited,original))
    const damaged=Buffer.from(original)
    damaged[50]^=1
    await assert.rejects(openSupport(binding,damaged,edited))
    const session=await openSupport(binding,original,edited)
    const plan=session.plan(hand), copy=input.edited.copy
    const confirm=(candidate,consent='preview',version=copy,choice=hand)=>session.confirm(choice,candidate,consent,version)
    assert.ok(confirm(plan).previewOnly)
    assert.throws(()=>confirm(plan,'approve'))
    assert.throws(()=>confirm(plan,'preview',input.reference.copy))
    assert.throws(()=>confirm(plan,'preview',copy,foot))
    const changed=structuredClone(plan)
    changed.frames[28].patch.joints.RightHand[0]+=.1
    assert.throws(()=>confirm(changed))
    const anchor=[400,1,-1]
    assert.throws(()=>confirm(session.plan({...hand,anchor}),'preview',copy,{...hand,anchor}))
    assert.throws(()=>planSupport({...input,...hand,actor:'无此演员'}))
    const bad=structuredClone(input)
    bad.edited.frames[8].tick=7
    assert.throws(()=>planSupport({...bad,...foot}))
    const suspended={...input,...foot,interval:[28,31]}
    assert.throws(()=>confirmPreview(suspended,planSupport(suspended),'preview'))
    assert.throws(()=>planSupport({...input,...foot,anchor}))
  })
}
