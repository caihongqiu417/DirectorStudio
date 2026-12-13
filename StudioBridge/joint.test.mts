import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir, mkdtemp, readFile, readdir, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {actionDuration, buildSequence, createRuntime, projectSchema} from '../SkillStudio/sdk/index.ts'
import {blank, buildNavigation, compile, navigationSchema, readWorld, replayWalk, Session} from '../MapStudio/sdk/index.ts'
import {revise, Stage, validate} from '../NpcSandbox/sdk/index.mjs'
import {mergeSkillCatalog, skillCatalog} from '../NpcSandbox/sdk/catalog.mjs'
import {bindActors, createSkillTrack, navigationMarkers, skillSchedule} from './index.mjs'

const examples = new URL('../SkillStudio/examples/', import.meta.url)
const readJson = async (url: URL) => JSON.parse(await readFile(url, 'utf8'))
const readSkill = async (file: string) => projectSchema.parse(await readJson(new URL(file, examples)))
const original = await readJson(new URL('../NpcSandbox/examples/moonlight.take.json', import.meta.url))
const runtime = await createRuntime(await readFile(new URL('../SkillStudio/public/runtime.wasm', import.meta.url)))

test('月桥独立导入和星织 SDK 对各示例的动作时长一致，超长动作显式报错', async () => {
  const files = (await readdir(examples)).filter(name => name.endsWith('.skillproject'))
  assert.ok(files.length >= 7)
  for (const file of files) {
    const project = await readSkill(file)
    const catalog = skillCatalog(project)
    const schedule = skillSchedule(project.skills, actionDuration)
    assert.deepEqual(catalog.skills, schedule.skills, file)
    assert.deepEqual(catalog.skillSeconds, schedule.skillSeconds, file)
  }
  const project = await readSkill('01-flight.skillproject')
  const sweep = {...project.skills[0], action: 'sweep' as const, spin: 1.5, duration: 2.4}
  const spinCatalog = (skill: unknown) => skillCatalog({...project, skills: [skill]})
  assert.equal(spinCatalog(sweep).skillSeconds[sweep.id], actionDuration(sweep))
  assert.equal(spinCatalog(sweep).skillSeconds[sweep.id], sweep.release + sweep.duration + sweep.recovery)
  assert.throws(() => spinCatalog({...sweep, duration: undefined}), /持续时间/)
  assert.throws(() => spinCatalog({...sweep, spin: -1}), /转速/)
  const slow = {...project.skills[0], count: 32, interval: 1}
  assert.throws(() => skillSchedule([slow], actionDuration), /15/)
  assert.throws(() => skillCatalog({...project, skills: [slow]}), /15/)
})

test('《回信》局部换招，坡地上近处接力、远处落空，重开保留原声与站位', async t => {
  // 只有显式要求留档时才写文件，每次独立创建，避免改写玩家原件。
  let output: string | undefined
  if (process.env.STUDIO_REVIEW_DIR) {
    await mkdir(process.env.STUDIO_REVIEW_DIR, {recursive: true})
    output = await mkdtemp(join(process.env.STUDIO_REVIEW_DIR, 'moonlight-'))
    t.diagnostic(output)
  }
  async function reopen(name: string, value: unknown) {
    const bytes = JSON.stringify(value)
    if (!output) return JSON.parse(bytes)
    const file = join(output, name)
    await writeFile(file, bytes, {flag: 'wx'})
    return JSON.parse(await readFile(file, 'utf8'))
  }

  const map = new Session(blank('坡地', 347, 'site'))
  const proposal = map.propose([{op: 'terrain', values: {form: 'hills', relief: 3}}])
  assert.equal(map.world.terrain.relief, 0)
  map.approve(proposal.id)
  const site = compile(readWorld(await reopen('world.json', map.world)))
  const project = projectSchema.parse(await reopen('linked.skillproject', await readSkill('02-linked.skillproject')))
  const [first, follow] = project.skills
  const source = structuredClone(original)
  const catalog = mergeSkillCatalog(source, skillCatalog(project))
  const cue = source.cues[3]
  const revised = await revise({take: {...source, ...catalog}, index: 3,
    beat: {...cue, skill: first.id}, camera: cue.camera}, {})
  const take = validate(await reopen('moonlight.take.json', revised))
  assert.deepEqual(source, original)
  assert.equal(take.pins.find(pin => pin.shot === 4).action, first.id)
  assert.equal(take.cues[3].skill, first.id)
  assert.equal(take.cues[3].frames, 60)
  assert.equal(take.frames, 449)
  assert.deepEqual(take.cues.map(c => c.frame), [0, 73, 165, 235, 295, 369])
  assert.deepEqual(take.cues.map(c => c.pcm), original.cues.map(c => c.pcm))
  assert.deepEqual(take.cues.map(c => c.text), original.cues.map(c => c.text))

  const report = []
  for (const [label, x] of [['near', 4], ['far', 17]] as const) {
    const nav = navigationSchema.parse(await reopen(label + '.navigation.json', {
      worldId: site.world.id, markers: [{id: 'west', at: [1, 2]}, {id: 'east', at: [x, 2]}],
      links: [{id: 'path', from: 'west', to: 'east', twoWay: true}]
    }))
    const graph = buildNavigation(site, nav, {mode: 'links'})
    const markers = navigationMarkers(graph)
    const route = graph.route('west', 'east')
    assert.ok(route)
    const walk = replayWalk(site, route)
    assert.ok('maxError' in walk && walk.maxError! < 1e-6)
    const actors = bindActors(project.actors, markers, [
      {actorId: 'a', entityId: 1, markerId: 'west'},
      {actorId: 'b', entityId: 2, markerId: 'east'}
    ])
    const track = createSkillTrack({skills: project.skills, graph: project.graph, actors, runtime,
      actionDuration, buildSequence, releasePose({entities}) {
        const {x, y, z} = entities[0].pos
        return {origin: {x, y: y + 1, z}}
      }
    })
    const stage = new Stage(track)
    await stage.replace(async () => take)
    let release = -1, contact = -1, passive = -1, contacts = 0
    for (let frame = 0; frame < take.frames; frame++) {
      stage.tick(frame / take.fps)
      const [sample] = track.sample(stage.frame)
      if (!sample) continue
      const {layers, contacts: hits} = sample.state
      if (release < 0 && layers.some(l => l.cast.skill.id === first.id && l.frame.shots.length)) release = frame
      if (contact < 0 && hits.some(c => actors.owners.get(c.target) === 'b' && !c.immune)) contact = frame
      if (passive < 0 && layers.some(l => l.cast.skill.id === follow.id && l.cast.passive)) passive = frame
      contacts = Math.max(contacts, hits.length)
    }
    stage.tick(take.frames / take.fps)
    assert.deepEqual(track.sample(stage.frame), [])
    assert.equal(release, 259)
    if (label === 'near') {
      assert.equal(contact, 274)
      assert.equal(passive, contact)
    } else {
      assert.equal(contact, -1)
      assert.equal(passive, -1)
      assert.equal(contacts, 0)
    }
    report.push({label, markers, routeMetres: route.length, walkErrorMetres: walk.maxError,
      releaseFrame: release, contactFrame: contact < 0 ? null : contact, passiveFrame: passive < 0 ? null : passive})
  }
  t.diagnostic(JSON.stringify(report))
  await reopen('report.json', {fps: take.fps, frames: take.frames, cueStarts: take.cues.map(c => c.frame), report})
})
