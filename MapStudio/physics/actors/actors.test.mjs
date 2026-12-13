import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createSystem,analyzeTrack,readBVH} from './index.mjs'
import {segmentGap} from './clearance.mjs'
import {dist} from './math.mjs'

const fixed={id:'fixture',position:[0,.35,0],halfExtents:[.25,.03,.18],supports:['seat']}
const seated={Pelvis:[0,.54,0],LeftThigh:[.1,.46,0],RightThigh:[-.1,.46,0],
  LeftShin:[.1,.49,.42],RightShin:[-.1,.49,.42],LeftFoot:[.1,.08,.4],RightFoot:[-.1,.08,.4],
  LeftToes:[.1,.035,.52],RightToes:[-.1,.035,.52],Chest:[0,.76,0]}
const frame=(tick,joints=seated,bodies=[])=>({tick,dt:1/30,time:tick/30,bodies,actors:[{id:'x',joints}],events:[]})

test('stationary feet and seat from source, moving target, release and bone lengths',()=>{
  const samples=Array(20).fill(seated)
  const surfaces=[fixed],track=analyzeTrack(samples,{firstTick:12,surfaces})
  assert.deepEqual(track.contacts.map(c=>c.kind),['foot','foot','seat'])
  const sys=createSystem({surfaces,tracks:{x:track}})
  const f=frame(18,seated,[{id:'fixture',position:[.03,.39,0],rotation:[0,0,0,1]}])
  const copy=structuredClone(f)
  const r=sys.step(f),j=r.actors[0].joints
  assert.deepEqual(f,copy)
  assert.ok(Math.abs(j.Pelvis[1]-.58)<1e-9)
  assert.ok(Math.abs(j.Pelvis[0]-.03)<1e-9)
  assert.ok(Math.abs(dist(j.LeftThigh,j.LeftShin)-dist(seated.LeftThigh,seated.LeftShin))<1e-9)
  assert.ok(r.channels.actors[0].contacts.every(c=>c.touching))
  for(let i=19;i<=31;i++)sys.step(frame(i))
  assert.equal(sys.step(frame(32)).events.filter(e=>e.type==='actor.release').length,3)
})

test('segment clearance at a face, a rounded corner, and a crossing',()=>{
  const half=[1,1,1]
  assert.equal(segmentGap([-2,2,0],[2,2,0],.5,half),.5)
  assert.ok(Math.abs(segmentGap([2,2,0],[2,2,0],.5,half)-Math.SQRT2+.5)<1e-9)
  assert.equal(segmentGap([-20,0,0],[.01,0,0],.1,half),-.1)
})

test('two actors, swept collision, rewind, isolate snapshots, and seek discontinuity',()=>{
  const setup={obstacles:[{id:'sphere',radius:.05}]}
  const sys=createSystem(setup)
  function input(t,x){
    const f=frame(t,{Chest:[0,1,0]},[{id:'sphere',position:[x,1,0],rotation:[0,0,0,1]}])
    f.actors.push({id:'__proto__',joints:{Chest:[0,1,3]}})
    return f
  }
  sys.step(input(0,-1))
  const saved=sys.snapshot(),hit=sys.step(input(1,1))
  assert.equal(hit.events.length,1)
  assert.equal(hit.events[0].actorId,'x')
  assert.equal(hit.events[0].sweptOnly,true)
  assert.ok(Math.abs(hit.events[0].fraction-.4)<1e-9)
  const [contact]=hit.channels.actors[0].sweeps
  assert.equal(contact.sweptOnly,true)
  assert.equal(contact.probe,'chest')
  assert.ok(Math.abs(contact.gap+.2)<1e-8&&contact.endGap>0)
  assert.deepEqual(hit.channels.actors[1].sweeps,[])
  assert.ok(sys.step(input(2,2)).actors[0].joints.Chest[0]>0)
  sys.restore(JSON.parse(JSON.stringify(saved)))
  saved.entries.length=0
  assert.deepEqual(sys.step(input(1,1)),hit)
  assert.deepEqual(sys.step(input(20,-1)),createSystem(setup).step(input(20,-1)))
})

test('partial pose and malformed input',()=>{
  const sys=createSystem()
  const partial={LeftFoot:[0,.05,0]}
  assert.equal(sys.step(frame(0,partial)).actors[0].joints.LeftFoot[1],.08)
  const f=frame(1)
  f.actors.push(f.actors[0])
  assert.throws(()=>sys.step(f),/duplicate/)
  assert.throws(()=>sys.step({...frame(1),dt:0}),/dt/)
})

const leap=new URL('../../../Assets/StreamingAssets/Fight/Moves/run_leap.bvh',import.meta.url)
test('real airborne BVH preserves a free flight phase',{skip:!existsSync(leap)&&'Requires DirectorStudio BVH fixture'},()=>{
  const text=readFileSync(leap,'utf8')
  const {samples}=readBVH(text)
  const plan=analyzeTrack(samples),sys=createSystem({tracks:{x:plan}})
  const r=sys.step(frame(45,samples[45]))
  assert.equal(r.channels.actors[0].contacts.length,0)
  assert.ok(Math.min(...Object.values(r.channels.actors[0].soleGaps))>.6)
})

if(process.env.ACTOR_REPORTS){
  const report=name=>JSON.parse(readFileSync(resolve(process.env.ACTOR_REPORTS,name+'.report.json'),'utf8'))
  test('review fixtures meet contact, clearance, drift, and undo tolerances',()=>{
    for(const label of ['original','low','raised','high','moved','pad','back']){
      const r=report(label)
      assert.ok(r.contact.seat.samples>=140 && r.contact.hand.samples>0)
      for(const c of Object.values(r.contact))assert.equal(c.miss,0,label)
      for(const o of r.clearances)for(const k of Object.values(o.parts))assert.ok(k.value<.0001,label)
      for(const p of r.plants)assert.ok(p.gap<.0001&&p.toeDrift<.0001,label)
      assert.ok(r.maxBoneError<.00001)
    }
    assert.equal(report('original').digest,report('undo').digest)
    assert.ok(report('high').plants.some(p=>p.heelLift>.04))
    assert.ok(report('avoid').rawObstacleGap<0&&report('avoid').solvedObstacleGap>0)
    assert.ok(report('pass').events.some(e=>e.sweptOnly))
    assert.ok(report('pad').contact.back.samples>0)
  })
  test('core timeline, seeking, and replay match the editable high seat',async()=>{
    const {createTimeline}=await import('../core/index.mjs')
    const take=JSON.parse(readFileSync(resolve(process.env.ACTOR_REPORTS,'high.json'),'utf8'))
    const timeline=createTimeline({
      fps:take.fps,length:take.raw.length,systems:{actors:createSystem(take.config)},
      sample:i=>({actors:[{id:'lead',joints:take.raw[i]}],bodies:take.bodies[i]})
    })
    try{
      for(const i of [0,54,69,210,349,73,523,346,69]){
        const work=timeline.at(i)
        assert.deepEqual(work.actors[0],take.actors[i])
        assert.deepEqual(work.channels.actors[0].diagnostics,[])
      }
    }finally{timeline.dispose()}
  })
}
