import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSession,createTake,createTimeline,createSystemSet,phases,scene} from '@director-studio/scene-physics'
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {dropTake} from './demo.mjs'

test('a map host can supply its compiler and stream NPC joints without local editor files',async()=>{
  const folder = await mkdtemp(join(tmpdir(),'physics-test-'))
  const path = join(folder,'world.json')
  const sdk = {
    readWorld:doc=>doc,
    compile:world=>({world,objects:[{id:'wall',body:{kind:'shape'},position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]}],
      obstacles:[{id:'wall',center:[0,0],half:[2,.2],low:0,high:2,yaw:0}]})
  }
  try {
    await writeFile(path,JSON.stringify({format:'zaojing/world@1',id:'yard'}))
    const layout = await scene.loadScene(path,{sdk,fps:30})
    const {bodies,skipped} = scene.rigidInputs(scene.sampleScene(layout))
    assert.deepEqual(skipped,[])
    assert.deepEqual(bodies[0].shapes[0].size,[4,2,.4])
    const systems = createSystemSet({scene:{scene:layout},actors:{},grasp:{},rigid:{bodies}})
    const timeline = createTimeline({fps:30,length:4,systems,
      sample:tick=>({actors:[{id:'guest',joints:{LeftHand:[tick/10,1,1]}}]})})
    try {
      const frame = timeline.at(3)
      assert.equal(frame.bodies[0].id,'wall')
      assert.deepEqual(frame.actors[0].joints.LeftHand,[.3,1,1])
    } finally { timeline.dispose() }
  } finally {
    await unlink(path)
    await rmdir(folder)
  }
})

test('portable scene, rigid and water retain frame identity after a rewind and a JSON round trip',()=>{
  const source = JSON.parse(JSON.stringify(dropTake()))
  const light = createTake(source), heavy = createTake(dropTake(6))
  try {
    const last = light.at(light.length - 1)
    const ball = frame => frame.bodies.find(b => b.id === 'ball')
    assert.ok(Math.abs(ball(last).position[1]) < .06)
    assert.ok(Math.abs(ball(heavy.at(heavy.length - 1)).position[1] + .5) < .004)
    assert.deepEqual(ball(last).proxies[0].position, ball(last).position)
    assert.equal(light.at(0).channels.environment.contacts.length,0)
    light.at(60).bodies.length = 0
    assert.deepEqual(light.at(light.length - 1), last)
    assert.deepEqual(source, JSON.parse(JSON.stringify(dropTake())))
  } finally { light.dispose(); heavy.dispose() }
})

test('host-sampled frames can use six systems and replace one backend',()=>{
  const {systems} = dropTake()
  systems.actors = {}
  systems.grasp = {}
  systems.cloth = {items:[{id:'rope',kind:'rope',vertices:[[0,1,0],[.1,1,0],[.2,1,0]],
    pins:[{index:0},{index:2,actor:'a',joint:'LeftHand'}]}]}
  const take = createTimeline({fps:24,length:12,dynamicIds:['ball'],systems:createSystemSet(systems),
    sample:tick=>({actors:[{id:'a',joints:{LeftHand:[.2,1+tick*.001,0]}}]})})
  try {
    const frame = take.at(10)
    for (const key of phases) assert.ok(Object.hasOwn(frame.channels,key),key)
    assert.deepEqual(frame.channels.cloth.items[0].vertices[2],[.2,1.01,0])
    take.at(1)
    assert.deepEqual(take.at(10), frame)
  } finally { take.dispose() }
  let disposals = 0
  const fake = () => ({step:()=>({events:[{type:'test'}]}),snapshot:()=>null,
    restore(){},dispose(){disposals++}})
  const replacement = createTake(dropTake(),{rigid:fake})
  try { assert.equal(replacement.at(0).events[0].type,'test') }
  finally { replacement.dispose() }
  assert.equal(disposals,1)
  assert.throws(()=>createSystemSet({actors:{},rigid:{}},{actors:fake,rigid:()=>null}),/Incomplete system/)
  assert.equal(disposals,2)
  assert.throws(()=>createSystemSet({typo:{}}),/No backend/)
})

test('edits, undo and redo all preserve the approved source until confirmed',()=>{
  const session = createSession(dropTake())
  const preview = session.propose(dropTake(6))
  assert.deepEqual(session.project,dropTake())
  session.approve(preview.id)
  assert.throws(()=>session.propose(dropTake(),preview.base),/Stale/)
  const undo = session.undo()
  assert.deepEqual(session.project,dropTake(6))
  session.approve(undo.id)
  const redo = session.redo()
  session.discard(redo.id)
  assert.throws(()=>session.approve(redo.id),/Expired/)
  assert.deepEqual(session.project,dropTake())
})
