import assert from 'node:assert/strict'
import { graphOf, graphRoot, removeNode, reviseGraph } from '../../sdk/board.js'
import { actorAt, modify, pt, Session } from '../../sdk/document.js'
import { validateEdges } from '../../sdk/graph.js'
import { actionState, buildSequence, checkCast } from '../../sdk/kit.js'
import type { Runtime } from '../../sdk/runtime.js'
import { edge, edited, playback, pulse } from './fixtures.js'

export function lockedDraft(runtime: Runtime) {
  const base = edited(['a', 'b', 'c'].map(id => pulse(id)), [edge('a', 'b'), edge('a', 'c')])
  const session = new Session({ ...base, locks: [{ id: 'a', part: 'casting' }] })
  const saved = structuredClone(session.accepted)
  const edges = graphOf(saved).edges
  const poses = { a: { x: -10.5, y: 84 } }
  assert.throws(() => reviseGraph(session.current, [...edges].reverse(), poses), /锁定/)
  assert.throws(() => removeNode(session.current, 'b'), /锁定/)
  assert.throws(() => modify(session.current, 'a', { count: 2 }), /锁定/)
  const draft = reviseGraph(modify(session.current, 'a', { area: 0.1 }), edges, poses)
  session.propose(draft)
  assert.equal(playback(runtime, session.current).sample(0.5).contacts[0].target, -1)
  const pending = structuredClone(session.current)
  assert.throws(() => session.propose(reviseGraph(session.current, [...edges].reverse(), poses)), /锁定/)
  assert.deepEqual(session.current, pending)
  session.cancel()
  assert.deepEqual(session.accepted, saved)
  assert.equal(playback(runtime, session.current).sample(0.5).contacts[0].target, 7)
  session.propose(draft)
  session.accept()
  session.undo()
  assert.deepEqual(session.current, saved)
  session.redo()
  const reopened = new Session(JSON.parse(JSON.stringify(session.accepted)))
  assert.deepEqual(reopened.accepted, pending)
  assert.equal(graphRoot(reopened.current, 'c'), 'a')
  assert.throws(() => removeNode(reopened.current, 'a'), /锁定/)
}

export function lockedActor(runtime: Runtime) {
  const freeze = pulse('pause', { pattern: 'flight', target: 'self', effect: 'freeze', duration: 1.5 })
  const skills = [freeze, ...['blocked', 'echo', 'resume'].map(id => pulse(id))]
  const edges = [edge('pause', 'blocked', 'finish', false), edge('pause', 'echo', 'finish'),
    edge('pause', 'resume', 'finish', false, 1)]
  const seq = playback(runtime, edited(skills, edges))
  assert.deepEqual(seq.casts.map(c => [c.skill.id, c.start]), [['pause', 0], ['echo', 1], ['resume', 2]])
  assert.deepEqual(actionState(seq.sample(1).statuses, 31, 1), { speed: 0, blocked: 'frozen' })
  assert.equal(actionState(seq.sample(2).statuses, 31, 2).speed, 1)
}

export function thawProject(direction = 1) {
  const target = { ...actorAt(7, 'ranger', 1, direction, 0), velocity: pt(4 * direction, 0) }
  return edited([pulse('pause', { name: '凝光定住目标', effect: 'freeze', duration: 0.75 }),
    pulse('echo', { name: '两次光环', count: 2, interval: 1 })],
  [edge('pause', 'echo', 'active')], [actorAt(31, 'astral', 0, 0, 0), target])
}

function checkBothPositions(check: (direction: number) => void) {
  const failures: string[] = []
  for (const direction of [1, -1]) {
    try { check(direction) }
    catch (error) { failures.push('direction=' + direction + ' ' + (error instanceof Error ? error.message : String(error))) }
  }
  if (failures.length) throw Error(failures.join('\n'))
}

export function thawBetweenPulses(runtime: Runtime) {
  checkBothPositions(direction => {
    const p = thawProject(direction)
    const sequence = playback(runtime, p)
    const frame = sequence.sample(2)
    // At 0.50 s the target stops at |x|=1. At 1.25 s it resumes 4 m/s.
    assert.equal(frame.motion.find(actor => actor.target === 7)!.pos.x, 4 * direction)
    assert.deepEqual(frame.statuses, [])
    const inside = playback(runtime, modify(p, 'echo', { area: 4 }))
    assert.deepEqual(inside.sample(2).contacts.map(c => c.target), [7, 7, 7])
    const expected = [[32, 7, 1], [33, -1, 2]]
    assert.deepEqual(frame.contacts.filter(c => c.shot >= 32).map(c => [c.shot, c.target, c.time]),
      expected, '2.00 s: |x| = 4 m, field + actor radius = 1.4 m; second pulse must miss. ' +
      'Observed targets: ' + frame.contacts.map(c => c.target).join(', '))
  })
}

export function lateFreezeProject(direction = 1) {
  const target = { ...actorAt(7, 'ranger', 1, direction, 0), velocity: pt(2 * direction, 0) }
  return edited([pulse('start', { name: '起势' }), pulse('long', { name: '延时光环', release: 1.5, area: 2 }),
    pulse('stop', { name: '凝光', release: 0.25, effect: 'freeze', duration: 2, area: 2 }),
    pulse('hit', { name: '命中后发光', color: '#e2ae4e' }), pulse('miss', { name: '落空后发光', color: '#795cca' })],
  [edge('start', 'long'), edge('start', 'stop', 'release', true, 0.25),
    edge('long', 'hit', 'contact'), edge('long', 'miss', 'miss')],
  [actorAt(31, 'astral', 0, 0, 0), target])
}

export function freezeDuringWindup(runtime: Runtime) {
  checkBothPositions(direction => {
    const p = lateFreezeProject(direction)
    const seq = playback(runtime, p)
    const frame = seq.sample(2)
    // Long field winds up at 0.5 s. Its sibling stops the target at 1 s.
    assert.equal(frame.motion.find(actor => actor.target === 7)!.pos.x, 2 * direction)
    assert.equal(actionState(frame.statuses, 7, 2).speed, 0)
    const cast = seq.casts.find(c => c.skill.id === 'long')!
    const control = playback(runtime, modify(p, 'stop', { effect: 'none' }))
    assert.equal(control.sample(2).motion.find(a => a.target === 7)!.pos.x, 4 * direction)
    assert.equal(control.casts.at(-1)?.skill.id, 'miss')
    assert.deepEqual(seq.casts.map(c => c.skill.id), ['start', 'long', 'stop', 'hit'],
      '2.00 s: target is frozen at |x| = 2 m inside 2.4 m. Snapshot x=' +
      cast.actors.find(a => a.id === 7)!.pos.x + ', contact target=' + cast.contacts[0]?.target +
      ', observed branch=' + seq.casts.at(-1)?.skill.id)
    assert.equal(cast.actors.find(a => a.id === 7)!.pos.x, 2 * direction)
    assert.equal(cast.contacts[0].target, 7)
  })
}

export function gapProject() {
  const second = pulse('later', { name: '等待两秒再接招', cooldown: 1 })
  return edited([pulse('open', { name: '起势' }), second], [edge('open', 'later', 'finish', false, 2)])
}

export function seekCastEligibility(runtime: Runtime) {
  const p = gapProject()
  const second = p.skills[1]
  const seq = playback(runtime, p)
  assert.deepEqual(seq.casts.map(c => c.start), [0, 3])
  assert.deepEqual(seq.sample(2).statuses, [])
  const reason = (s: typeof second, at: number) => checkCast(s, 31, at, seq.casts, seq.sample(at).statuses)
  assert.equal(reason(second, 3.25), 'cooldown')
  assert.equal(reason(second, 4), undefined)
  assert.equal(checkCast(second, 31, 2, seq.casts.filter(c => c.start <= 2), []), undefined)
  const observed = [reason(second, 2), reason(pulse('other'), 2)]
  assert.deepEqual(observed, [undefined, undefined],
    '2.00 s is idle. Future cast begins at 3.00 s. Observed: ' + observed.join(', '))
}

export function acquisitionRange(runtime: Runtime) {
  const opening = pulse('open', { area: 0.1 })
  const flight = pulse('pick', { pattern: 'flight', target: 'enemy', area: 0, range: 3 })
  for (const direction of [-1, 1]) {
    const caster = actorAt(31, 'astral', 0, 0, 0)
    const target = { ...actorAt(7, 'ranger', 1, direction * 2, 0), velocity: pt(direction * 2, 0) }
    const p = edited([opening, flight], [edge('open', 'pick', 'finish')], [caster, target])
    const session = new Session({ ...p, aim: pt(-6 * direction, 0) })
    const observe = () => {
      const frame = playback(runtime, session.current).sample(1.5)
      assert.equal(frame.motion.find(a => a.target === 7)!.pos.x, 4 * direction)
      return frame.layers.find(l => l.cast.skill.id === 'pick')!.frame.shots[0].target
    }
    assert.equal(observe(), -1)
    session.propose(modify(session.current, 'pick', { range: 4 }))
    assert.equal(observe(), 7)
    session.cancel()
    assert.equal(observe(), -1)
  }
}

export function simultaneousStacks(runtime: Runtime) {
  const stack = { duration: 1, mark: '同一印记', effect: 'freeze' as const, stacks: 2 }
  const skills = [pulse('open'), pulse('left', stack), pulse('right', stack),
    pulse('leftChild'), pulse('rightChild')]
  for (const siblings of [['left', 'right'], ['right', 'left']]) {
    const p = edited(skills, [...siblings.map(id => edge('open', id)),
      edge('left', 'leftChild', 'active'), edge('right', 'rightChild', 'active')])
    const seq = playback(runtime, p)
    assert.deepEqual(seq.casts.map(c => [c.skill.id, c.start]),
      [['open', 0], ...siblings.map(id => [id, 0.5]), [siblings[1] + 'Child', 1]])
    const statuses = seq.sample(1).statuses
    assert.deepEqual(statuses.map(s => [s.target, s.effect, s.stacks, s.active, s.start, s.end]),
      [[7, 'freeze', 2, true, 1, 2]])
    assert.deepEqual(seq.sample(2).statuses, [])
    assert.deepEqual(seq.sample(1).statuses, statuses)
  }
}

export function areaBranches(runtime: Runtime) {
  const skills = [pulse('ring'), pulse('seen'), pulse('empty')]
  const edges = [edge('ring', 'seen', 'contact'), edge('ring', 'empty', 'miss')]
  for (const x of [-2, 2]) {
    const target = actorAt(7, 'ranger', 1, x, 0)
    for (const immune of [false, true]) {
      const session = new Session(edited(skills, edges,
        [actorAt(31, 'astral', 0, 0, 0), { ...target, immune }]))
      const observe = () => playback(runtime, session.current)
      assert.equal(observe().casts[1].skill.id, 'empty')
      session.propose(modify(session.current, 'ring', { area: 1.6 }))
      const widened = observe()
      assert.equal(widened.casts[1].skill.id, immune ? 'empty' : 'seen')
      assert.deepEqual(widened.sample(0.5).contacts.map(c => [c.target, c.immune]), [[7, immune]])
      session.cancel()
      assert.deepEqual(observe().sample(0.5).contacts.map(c => c.target), [-1])
    }
  }
}

export function multipleSockets(runtime: Runtime) {
  const skill = pulse('thread', { pattern: 'flight', target: 'ground', count: 3, interval: 0.25,
    speed: 2, range: 12, area: 0, trail: 0 })
  const caster = { ...actorAt(31, 'astral', 0, 0, 0), velocity: pt(0.5, 0) }
  const project = edited([skill], [], [caster])
  // Each coordinate includes the caster's motion. The third is a prop tip.
  const origins = [{ x: -0.3, y: 1.1, z: 0.2 }, { x: 0.45, y: 1.2, z: -0.2 },
    { x: 0.65, y: 2.3, z: 0.6 }]
  const seq = buildSequence(runtime, [skill], skill.id, project.actors,
    () => ({ origins, aim: project.aim }), [])
  for (const id of [2, 0, 1]) {
    const time = skill.release + id * skill.interval
    const single = runtime.sample(skill, project.actors, time, origins[0], project.aim, origins)
    assert.deepEqual(single.shots.find(s => s.id === id)?.pos, origins[id])
    assert.deepEqual(seq.sample(time).layers[0].frame.shots, single.shots)
  }
  const fallback = runtime.sample(skill, project.actors, 1, origins[0], project.aim, origins.slice(0, 2))
  assert.deepEqual(fallback.shots.find(s => s.id === 2)?.pos,
    { ...origins[0], x: origins[0].x + caster.velocity.x * 2 * skill.interval })
}

export function graphLimit(runtime: Runtime) {
  const skills = Array.from({ length: 16 }, (_, i) => pulse('n' + i))
  const edges = skills.slice(1).map(s => edge(skills[0].id, s.id))
  const p = edited(skills, edges)
  assert.equal(playback(runtime, p).casts.length, 16)
  const session = new Session(p)
  session.propose(modify(p, 'n0', { area: 2 }))
  const before = structuredClone(session.current)
  const revision = session.revision
  assert.throws(() => session.propose({ ...p, skills: [...skills, pulse('oneTooMany')] }))
  assert.throws(() => validateEdges(skills, [...edges, edge('n1', 'n0')]), /循环/)
  assert.deepEqual(session.current, before)
  assert.deepEqual(session.accepted, p)
  assert.equal(session.revision, revision)
}

export function runtimeLimit(runtime: Runtime) {
  const actors = Array.from({ length: 64 }, (_, i) => actorAt(200 - i, 'astral', i === 0 ? 0 : 1, 0, 0))
  const p = edited([pulse('ring', { count: 32 })], [], actors)
  const skill = p.skills[0]
  const origin = { x: 0, y: 1, z: 0 }
  const sockets = Array.from({ length: 32 }, () => origin)
  const full = () => runtime.sample(skill, p.actors, 0.5, origin, p.aim, sockets)
  const saved = full()
  assert.equal(saved.contacts.length, 32 * 63)
  assert.equal(new Set(saved.contacts.map(c => [c.shot, c.target].join('/'))).size, 32 * 63)
  assert.throws(() => runtime.sample(skill, [...actors, actorAt(1, 'ranger', 1, 0, 0)], 0.5, origin, p.aim), RangeError)
  assert.throws(() => runtime.sample({ ...skill, count: 33 }, actors, 0.5, origin, p.aim), RangeError)
  assert.throws(() => runtime.sample(skill, actors, 0.5, origin, p.aim, [...sockets, origin]), RangeError)
  assert.deepEqual(full(), saved)
}
