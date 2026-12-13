import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {createSession,createTake,scene} from '../../index.mjs'
import {transformTake} from './pose.mjs'
import {homedir} from 'node:os'

const base=resolve(homedir(),'Documents/ZaojingReview/CinePhysics-1213')
const root=join(base,'core/director-clip')
const folder=resolve(root,process.argv[2]??'')
assert(folder.startsWith(root+'\\')||folder.startsWith(root+'/'),'Expected release directory')
const dest=await mkdtemp(join(root,'check-'))
const save=(name,data)=>writeFile(join(dest,name),JSON.stringify(data)+'\n',{flag:'wx'})
const hash=x=>createHash('sha256').update(x).digest('hex')
const baseline=await readFile(join(base,'grasp/baseline.json'))
const report={release:folder,cases:[]}
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))

function replay(project,cue){
  const timeline=createTake(project)
  try{
    const frames=project.frames.map((source,tick)=>{
      const frame=timeline.at(tick)
      assert.deepEqual(frame.actors,source.actors)
      const body=frame.bodies.find(b=>b.id===cue.body)
      const b=source.bodies.find(b=>b.id===cue.body)
      assert.equal(body.poseSource,'host')
      assert(distance(body.position,b.position)<1e-9)
      assert(distance(body.rotation,b.rotation)<1e-6)
      assert(project.systems.scene.scene.meshes[body.geometry].primitives.length>0)
      assert.deepEqual(body.shape,body.shapes[0])
      assert(distance(scene.worldPoint(body,body.shape.offset),body.proxies[0].position)<1e-6)
      for(const a of body.anchors)assert(distance(scene.worldPoint(body,a.local),a.position)<1e-6)
      assert(!frame.channels.rigid)
      return frame
    })
    const rewind=[cue.tick,0,cue.tick-1,cue.tick+1,project.frames.length-1]
    for(const t of rewind)assert.deepEqual(timeline.at(t),frames[t])
    const {actor,hand,anchor}=cue.receiver
    const gap=frames[cue.tick].channels.grasp.contacts.find(c=>
      c.actorId===actor&&c.side===hand.toLowerCase()&&c.gripId===anchor&&c.bodyId===cue.body)
    const events=frames.flatMap(f=>f.events)
    return {events,rewind,receiverGapMm:1000*gap.gap,
      owners:frames.map(f=>f.channels.grasp.owners.find(o=>o.bodyId===cue.body)?.actorId??null),
      digest:hash(JSON.stringify(frames))}
  }finally{timeline.dispose()}
}

// Normalize signed zero through the same JSON wire format as the exported take.
for(const [i,raw] of JSON.parse(JSON.stringify(JSON.parse(baseline))).entries()){
  const path=join(folder,i+'.take.json')
  const bytes=await readFile(path)
  const project=JSON.parse(bytes)
  assert.equal(project.source.samplesSha256,hash(baseline))
  const pack=resolve(import.meta.dirname,'../../../../Tools/Verification/PropRecast',raw.name+'·双人交接.directorpack')
  assert.equal(project.source.packSha256,hash(await readFile(pack)))
  const cue=project.systems.scene.scene.interactions.find(c=>c.kind==='handoff')
  for(const [tick,row] of raw.rows.entries()){
    const f=project.frames[tick]
    assert.deepEqual(f.bodies[0].position,row.body.position)
    assert.deepEqual(f.bodies[0].rotation,row.body.rotation)
    assert(!f.events&&!f.channels&&!f.check)
    for(const actor of row.actors)for(const side of ['left','right']){
      const hand=f.actors.find(a=>a.id===actor.id).hands[side]
      for(const k of ['palm','rotation','pads','fingers'])assert.deepEqual(hand[k],actor.hands[side][k])
    }
  }
  const session=createSession(project)
  const original=replay(project,cue)
  assert(original.events.some(e=>e.type==='grasp.transfer'&&e.tick===cue.tick))
  assert(!original.events.some(e=>e.type==='grasp.miss'))
  const item={name:raw.name,original,variations:[]}
  for(const [name,transform] of [
    ['moved',{actorId:cue.receiver.actor,offset:[0,0,.2]}],
    ['opposite',{actorId:cue.receiver.actor,offset:[0,0,-.2]}],
    ['turned',{yaw:Math.PI*.7,offset:[1.2,.35,-2.5]}]
  ]){
    const preview=session.propose(transformTake(session.project,transform))
    const edit=i+'-'+name+'.take.json'
    await save(edit,preview.project)
    const played=replay(JSON.parse(await readFile(join(dest,edit))),cue)
    assert.deepEqual(session.project,project)
    if(transform.actorId){
      assert(!played.owners.includes(cue.receiver.actor))
      assert(played.events.some(e=>e.type==='grasp.miss'&&e.actorId===cue.receiver.actor&&e.reason==='distance'))
      assert(!played.events.some(e=>e.type==='grasp.transfer'))
    }else{
      assert.deepEqual(played.events,original.events)
      assert.deepEqual(played.owners,original.owners)
      assert(Math.abs(played.receiverGapMm-original.receiverGapMm)<1e-6)
    }
    session.approve(preview.id)
    const undo=session.undo()
    assert.deepEqual(session.project,preview.project)
    const restored=replay(undo.project,cue)
    assert.deepEqual(restored,original)
    assert.deepEqual(session.approve(undo.id),project)
    item.variations.push({edit,transform,played,undoDigest:restored.digest})
  }
  await save(i+'-undo.take.json',session.project)
  assert.equal(hash(bytes),hash(await readFile(path)))
  assert.equal(hash(bytes),hash(await readFile(join(dest,i+'-undo.take.json'))))
  report.cases.push(item)
  console.log('PASS',raw.name,original.digest)
}
await save('report.json',report)
console.log(dest)
