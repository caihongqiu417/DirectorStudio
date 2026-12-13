import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {sampleHitResponse} from '../motion/response.js'
import {actorAt, createSkill, emptyProject, projectSchema, pt} from '../sdk/document.js'
import {createRuntime} from '../sdk/runtime.js'
import type {Entity} from '../sdk/model.js'

test('a real contact starts the response; misses, immunity, rewinds and reopen preserve the outcome', async () => {
  const runtime = await createRuntime(await readFile(new URL('../public/runtime.wasm', import.meta.url)))
  const caster = actorAt(1, 'caster', 0, 0, 0)
  const target = actorAt(7, 'target', 1, 5, 0)
  const project = emptyProject()
  project.actors = [caster, target]
  project.skills = [{...createSkill('接触反应', 'response'), count: 1, path: 'line', speed: 10,
    radius: .1, area: 0, release: .5, range: 10, bend: 0, lift: 0}]
  // Exercise a real legacy project even when the editor starts emitting defaults.
  Reflect.deleteProperty(project.skills[0], 'expression')
  const reopened = projectSchema.parse(JSON.parse(JSON.stringify(project)))
  const origin = {x: 0, y: target.height * .55, z: 0}
  function sample(t: number, receiver: Entity, saved = false) {
    const skill = (saved ? reopened : project).skills[0]
    const frame = runtime.sample(skill, [caster, receiver], t, origin, pt(5, 0))
    const contact = frame.contacts.findLast(h => h.target === receiver.id && !h.immune)
    return {contact, pose: sampleHitResponse(contact ? t - contact.time : null)}
  }
  const hit = sample(1, target)
  assert.ok(hit.contact && Math.abs(hit.contact.time - .95) < 1e-6)
  assert.ok(hit.pose && hit.pose.leanBack > .17)
  assert.equal(sample(1, {...target, immune: true}).pose, null)
  assert.equal(sample(1, {...target, velocity: pt(0, 3)}).pose, null)
  assert.equal(sample(.94, target).pose, null)
  assert.deepEqual(sample(1, target, true), hit)
})

test('bend peaks first, knees absorb load later, torso rebounds once and comes to rest', () => {
  for (const profile of ['basic', 'heavy'] as const) {
    const heavy = profile === 'heavy'
    const peak = heavy ? .075 : .055
    const rebound = heavy ? .36 : .235
    const at = (t: number) => sampleHitResponse(t, {profile, side: 1})!
    assert.equal(at(0).leanBack, 0)
    assert.equal(at(0).crouch, 0)
    assert.ok(at(1/30).leanBack > .14, 'visible on the first frame following impact at 30 fps')
    assert.ok(at(peak).leanBack > (heavy ? .4 : .2))
    assert.ok(at(peak + .038).crouch > at(peak).crouch)
    assert.ok(at(rebound).leanBack < -.04)
    const duration = at(0).duration
    for (const weight of [.4, 1, 1.8]) {
      let previousTime = -1
      for (let f = 0; f/240 < duration; f++) {
        const pose = sampleHitResponse(f/240, {profile, weight, amplitude: 1.8})!
        assert.ok(pose.crouch >= 0 && pose.crouch < .14)
        assert.ok(pose.poseTime > previousTime && pose.poseTime < duration)
        previousTime = pose.poseTime
      }
    }
    const end = at(duration - .0001)
    assert.ok(Math.abs(end.leanBack) < .00001 && end.crouch < .00001)
    assert.equal(at(duration), null)
  }
})

test('weight changes the impulse, amplitude changes excursion, side mirrors only yaw', () => {
  const at = (t: number, weight: number, amplitude: number, side = 1) =>
    sampleHitResponse(t, {profile: 'heavy', weight, amplitude, side})!
  const high = at(.033, 1.8, 1)
  const light = at(.033, .4, 1)
  assert.ok(high.leanBack > light.leanBack * 1.6)
  assert.equal(at(.075, .4, 1).leanBack, at(.075, 1.8, 1).leanBack)
  const wide = at(.033, 1.8, 1.8)
  assert.equal(wide.poseTime, high.poseTime)
  assert.equal(wide.duration, high.duration)
  for (const key of ['leanBack', 'twist', 'crouch'] as const)
    assert.ok(Math.abs(wide[key] - high[key] * 1.8) < 1e-12)
  assert.deepEqual(at(.033, 1.8, 1, -1), {...high, twist: -high.twist})
  assert.equal(at(.033, 1.8, 1, 0).twist, 0)
})

test('invalid time is silent and unsupported numeric settings stay bounded', () => {
  for (const t of [null, undefined, -.001, Infinity, NaN]) assert.equal(sampleHitResponse(t), null)
  assert.deepEqual(sampleHitResponse(.02, {weight: NaN, amplitude: Infinity}), sampleHitResponse(.02))
  assert.deepEqual(sampleHitResponse(.09, {weight: 4, amplitude: -3, side: 5}),
    sampleHitResponse(.09, {weight: 1.8, amplitude: .4, side: 1}))
})
