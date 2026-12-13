import assert from 'node:assert/strict'
import { graphOf, reviseGraph } from '../../sdk/board.js'
import { actorAt, pt, Session } from '../../sdk/document.js'
import { buildSequence } from '../../sdk/kit.js'
import type { Runtime } from '../../sdk/runtime.js'
import { edge, edited, playback, pulse, sockets } from './fixtures.js'

export function replayEveryFrame(runtime: Runtime) {
  const actors = [actorAt(31, 'astral', 0, 0, 0),
    { ...actorAt(7, 'ranger', 1, 0.8, 0), velocity: pt(0.5, 0) }]
  const p = edited([pulse('hold', { effect: 'freeze', release: 0.35, duration: 0.65, area: 3 }),
    pulse('again', { count: 2, interval: 0.175, area: 3 })],
  [edge('hold', 'again', 'release', true, 0.45)], actors)
  const contactTimes = [0.35, 1.3, 1.475]
  // Integer frame division can land either side of a binary approximation.
  // These tolerances are far below one frame at every supported rate.
  for (const fps of [24, 30, 60] as const) {
    const session = new Session({ ...p, fps })
    const saved = structuredClone(session.accepted)
    const reopened = new Session(JSON.parse(JSON.stringify(saved)))
    const forward = playback(runtime, session.current)
    const reverse = playback(runtime, reopened.current)
    const finalFrame = Math.ceil(forward.span * fps)
    const samples = []
    for (let frame = 0; frame <= finalFrame; frame++) {
      const t = frame / fps
      const sample = forward.sample(t)
      const expected = contactTimes.filter(at => at <= t + 1e-10)
      assert.equal(sample.contacts.length, expected.length, fps + ' fps, frame ' + frame)
      sample.contacts.forEach((c, i) => {
        assert.equal(c.target, 7)
        assert.ok(Math.abs(c.time - expected[i]) < 1e-9)
      })
      const stopped = t >= 0.35 && t < 1
      assert.equal(sample.statuses.length, stopped ? 1 : 0)
      const target = sample.motion.find(actor => actor.target === 7)!
      const expectedX = 0.8 + 0.5 * (Math.min(0, t - 0.35) + Math.max(0, t - 1))
      assert.ok(Math.abs(target.pos.x - expectedX) < 1e-9)
      samples.push(sample)
    }
    for (let frame = finalFrame; frame >= 0; frame--) {
      assert.deepEqual(reverse.sample(frame / fps), samples[frame])
    }
    assert.deepEqual(session.accepted, saved)
    assert.deepEqual(reopened.accepted, saved)
  }
}

export function legacySave(runtime: Runtime) {
  const p = edited([pulse('a'), pulse('b')])
  delete p.graph
  p.skills[0].link = { next: 'b', when: 'contact', passive: true, wait: 0.25 }
  const session = new Session(JSON.parse(JSON.stringify(p)))
  const saved = JSON.stringify(session.accepted)
  const before = buildSequence(runtime, session.current.skills, 'a', p.actors,
    (s, _t, actors) => ({ origins: sockets(s, actors), aim: p.aim }))
  assert.deepEqual(before.casts.map(c => [c.skill.id, c.start]), [['a', 0], ['b', 0.75]])
  const edges = graphOf(session.current).edges
  assert.equal(JSON.stringify(session.accepted), saved)
  session.propose(reviseGraph(session.current, edges, { a: { x: 10, y: -2 } }))
  session.accept()
  const reopened = new Session(JSON.parse(JSON.stringify(session.current)))
  assert.equal(reopened.current.skills[0].link, undefined)
  assert.deepEqual(reopened.current.graph!.edges, edges)
  const after = playback(runtime, reopened.accepted)
  for (const t of [1.25, 0, 0.75, 3, 0.5, 1.25]) {
    assert.deepEqual(after.sample(t).contacts, before.sample(t).contacts)
    assert.deepEqual(after.sample(t).motion, before.sample(t).motion)
  }
}
