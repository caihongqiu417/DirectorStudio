import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {blank, Session as MapSession, compile as compileWorld, buildNavigation} from '../MapStudio/sdk/index.ts'
import {Session as SkillSession, emptyProject, createSkill, timeline} from '../SkillStudio/sdk/document.ts'
import {createRuntime} from '../SkillStudio/sdk/runtime.ts'
import {prepare, compile, Stage} from '../NpcSandbox/sdk/index.mjs'
import {bindActors, navigationMarkers, createSkillTrack, skillSchedule} from './index.mjs'

const runtime = await createRuntime(await readFile(new URL('../SkillStudio/public/runtime.wasm', import.meta.url)))
const cast = [{id: 'east', name: '云'}, {id: 'west', name: '风'}]
const bindings = [
  {actorId: 'west', entityId: 2, markerId: 'start'},
  {actorId: 'east', entityId: 1, markerId: 'end'}
]
const silent = {synthesize: async lines => lines.map(() => Buffer.alloc(0))}
const beat = (actor: string, target: string, skill = '') =>
  ({actor, target, skill, action: skill ? 'skill' : 'listen', text: ''})
const beats = [beat('east', 'west'), beat('west', 'east', 'cloud'), beat('east', 'west', 'cloud')]

function scene() {
  const map = new MapSession(blank('坡地', 347, 'site'))
  const edit = map.propose([{op: 'terrain', values: {form: 'hills', relief: 3}}])
  assert.equal(map.world.terrain.relief, 0)
  map.approve(edit.id)
  const site = compileWorld(map.world)
  const graph = buildNavigation(site, {worldId: map.world.id,
    markers: [{id: 'end', at: [4, 2]}, {id: 'start', at: [1, 2]}]})
  const markers = navigationMarkers(graph)

  const doc = new SkillSession(emptyProject())
  const skill = {...createSkill('浮云', 'cloud'), release: .8, recovery: .9,
    count: 1, path: 'line' as const, bend: 0, lift: 0}
  doc.propose({...doc.accepted, fps: 60, skills: [skill]})
  assert.equal(doc.accepted.skills.length, 0)
  doc.accept()
  const {actors: templates, skills} = doc.accepted
  const actors = bindActors(templates, markers, bindings)
  const input = {cast, ...skillSchedule(skills)}
  const releases: number[] = []
  const track = createSkillTrack({skills, actors, runtime, timeline,
    releasePose({entities, releaseSeconds}) {
      releases.push(releaseSeconds)
      const {x, y, z} = entities[0].pos
      return {origin: {x, y: y + 1, z}}
    }
  })
  return {site, markers, templates, actors, input, skill, releases, track, stage: new Stage(track)}
}

test('确认地图和技能后在坡地互换施法者，按沙盒帧率采样，保留上一镜的状态', async () => {
  const {stage, track, input, site, actors, templates, skill, releases} = scene()
  const take = await prepare({...input, beats}, silent)
  const [, first, second] = take.cues
  assert.equal(take.fps, 30)
  assert.equal(first.frames, 51)
  assert.equal(actors.entities.get('west').pos.y, site.ground.height([1, 2]))
  assert.notEqual(actors.entities.get('west').pos.y, actors.entities.get('east').pos.y)
  assert.ok(templates.every(a => a.pos.y === 0))
  await stage.replace(async () => take)
  for (let f = 0; f <= take.frames; f++) {
    stage.tick(f / take.fps)
    const samples = track.sample(stage.frame)
    if (f < first.frame || f === take.frames) assert.deepEqual(samples, [])
    if (f === second.frame) {
      assert.equal(samples.length, 2)
      assert.equal(samples[0].state.statuses[0].active, true)
      assert.equal(samples[1].time, 0)
    }
    for (const cue of [first, second]) {
      if (f === cue.frame + 45) {
        const {time, state} = samples.find(s => s.cue === cue)
        assert.equal(time, 1.5)
        assert.deepEqual(state.contacts.map(c => actors.owners.get(c.target)), [cue.target])
      }
    }
  }
  assert.deepEqual(releases, [first, second].map(c => c.frame / take.fps + skill.release))
})

test('跳帧按原起势时间采样，中断清空状态，换片不补发过期动作', async () => {
  const {stage, track, input, releases} = scene()
  const take = await prepare({...input, beats}, silent)
  await stage.replace(async () => take)
  const late = take.cues[1].frame + 45
  stage.tick(late / take.fps)
  const [sample] = track.sample(stage.frame)
  assert.equal(sample.time, 1.5)
  assert.equal(sample.state.contacts[0].target, 1)
  stage.interrupt()
  assert.deepEqual(track.sample(late), [])
  await stage.replace(async () => take)
  stage.tick(take.cues[2].frame / take.fps)
  assert.deepEqual(track.sample(stage.frame).map(s => s.cue.actor), ['east'])
  assert.equal(releases.length, 2)
})

test('沙盒直接编译的技能片段可以独立播放', async () => {
  const {input, stage, track} = scene()
  const take = await compile(input, [beats[1]], silent)
  await stage.replace(async () => take)
  stage.tick(1.5)
  assert.equal(track.sample(stage.frame)[0].state.contacts[0].target, 1)
})

test('第三人进入场内后由技能内核选敌，剧情目标不代替实际接触者', async () => {
  const {templates, markers, input, skill} = scene()
  const actors = bindActors(templates, [...markers, {id: 'near', translation: [2.5, 0, 2]}],
    [...bindings, {actorId: 'guest', entityId: 3, markerId: 'near'}])
  const track = createSkillTrack({skills: [skill], actors, runtime, timeline,
    releasePose({entities}) {
      const {x, y, z} = entities[0].pos
      return {origin: {x, y: y + 1, z}}
    }
  })
  const stage = new Stage(track)
  const take = await compile({...input, cast: [...cast, {id: 'guest', name: '雨'}]}, [beats[2]], silent)
  await stage.replace(async () => take)
  stage.tick(1.5)
  const [sample] = track.sample(stage.frame)
  assert.equal(sample.cue.target, 'west')
  assert.equal(actors.owners.get(sample.state.contacts[0].target), 'guest')
})

test('跨高差的落点与无附加状态的环绕在动作收势后仍可采样', async () => {
  const {templates, skill} = scene()
  const actors = bindActors(templates, [
    {id: 'start', translation: [0, 0, 0]}, {id: 'end', translation: [3, 8, 0]}
  ], bindings)
  const origin = {x: 0, y: 1, z: 0}
  const aim = actors.entities.get('east').pos
  for (const def of [
    {...skill, target: 'ground', speed: 1, effect: 'none'},
    {...skill, target: 'self', path: 'orbit', duration: 8, effect: 'none'}
  ] as const) {
    const track = createSkillTrack({skills: [def], actors, runtime, timeline, releasePose: () => ({origin})})
    const stage = new Stage(track)
    const follow = Array.from({length: 10}, () => beats[0])
    const take = await compile({cast, ...skillSchedule([def])}, [beats[1], ...follow], silent)
    await stage.replace(async () => take)
    stage.tick(0)
    for (const t of [6.5, 8.5]) {
      stage.tick(t)
      const expected = runtime.sample(def, [...actors.entities.values()], t, origin, aim)
      assert.ok(expected.shots.length || expected.contacts.length)
      const [active] = track.sample(stage.frame)
      assert.ok(active, def.path + ' 在 ' + t + ' 秒提前结束')
      assert.deepEqual(active.state, expected)
    }
  }
})

test('拒绝错误的站位、重复实体和未绑定的技能', async () => {
  const {templates, markers, input, stage} = scene()
  assert.throws(() => bindActors(templates, [], bindings), /地图标记/)
  assert.throws(() => bindActors(templates, markers, [bindings[0], {...bindings[1], entityId: 2}]), /重复/)
  const take = await prepare({...input, skills: ['mist'], beats: [beat('east', 'west', 'mist')]}, silent)
  await assert.rejects(stage.replace(async () => take), /技能未绑定/)
  const stale = await compile({...input, skillSeconds: {cloud: 1.6}}, [beats[1]], silent)
  await assert.rejects(stage.replace(async () => stale), /镜头短于技能动作/)
})
