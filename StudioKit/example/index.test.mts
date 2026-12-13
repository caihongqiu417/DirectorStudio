import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Session } from '../../MapStudio/sdk/index.ts'
import { validate } from '../../NpcSandbox/sdk/index.mjs'
import { example, open, rehearse, replay, save } from './index.mts'

test('两人按作品帧走位，绳端跟随，回拖和从磁盘重开均得到相同的帧', async t=>{
  const root = await mkdtemp(join(tmpdir(),'studio-rehearsal-'))
  t.after(()=>{
    assert.equal(dirname(resolve(root)),resolve(tmpdir()))
    return rm(root,{recursive:true,force:true})
  })
  const dir = join(root,'take')
  const read = async (file:string)=>JSON.parse(await readFile(join(dir,file+'.json'),'utf8'))
  const report = await save(dir)
  const take = validate(await read('npc.take'))
  const source = await open(dir)
  assert.equal(take.frames,report.frames)
  assert.equal(report.frames,176)
  assert.equal(report.fps,30)
  assert.equal(report.routeMetres,2.4)
  assert.ok(report.walkErrorMetres<1e-6 && report.maxPinErrorMetres<1e-6)
  const replayed = replay(await read('physics.take'))
  assert.equal(replayed.report.sha256,report.sha256)
  assert.equal((await rehearse(source)).report.sha256,report.sha256)
  const frames = await read('samples')
  const head = frames[0], mid = frames[report.scrub[0]], tail = frames.at(-1)
  assert.ok(Math.abs(mid.actors[0].joints.Root[0]-head.actors[0].joints.Root[0]-.6)<1e-6)
  assert.ok(Math.abs(tail.actors[1].joints.Root[0]-mid.actors[1].joints.Root[0]-.49)<1e-6)
  assert.ok(mid.vertices[source.rope.segments/2][1]<head.vertices[source.rope.segments/2][1]-.1)
  for (const frame of frames) {
    assert.deepEqual(frame.vertices[0],frame.actors[0].joints.Grip)
    assert.deepEqual(frame.vertices.at(-1),frame.actors[1].joints.Grip)
  }
  await assert.rejects(save(dir),{code:'EEXIST'})
  assert.deepEqual(await read('report'),report)
})

test('旋转并平移地图站位后，运动方向和绳端一起变化，修改剧本可以取消位移', async ()=>{
  const source = example()
  source.navigation.markers=[{id:'west',at:[5,3]},{id:'east',at:[5,5.6]}]
  const moved = await rehearse(source)
  const first = moved.samples[0], last = moved.samples.at(-1)!
  assert.ok(Math.abs(first.vertices[0][0]-5)<1e-6)
  assert.ok(Math.abs(last.vertices[0][2]-3.6)<1e-6)
  source.script.beats[1].action='listen'
  const still = await rehearse(source)
  assert.notEqual(still.report.sha256,moved.report.sha256)
  assert.ok(Math.abs(still.samples.at(-1)!.vertices[0][2]-3)<1e-6)
})

test('阻塞预览不能用于排练，放弃预览保留原路，错误的演员绑定必须报错', async ()=>{
  const source = example(), map = new Session(source.world)
  const edit = map.propose([{op:'insert',node:{
    id:'crate',name:'挡路箱',body:{kind:'shape',shape:'box',width:.7,depth:.7,height:1.2}
  }}])
  await assert.rejects(rehearse({...source,world:edit.world}),/没有可通行/)
  map.discard(edit.id)
  assert.equal((await rehearse({...source,world:map.world})).report.routeMetres,2.4)
  source.script.cast[1].id='absent'
  await assert.rejects(rehearse(source),/未知标记/)
})
