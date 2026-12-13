import assert from 'node:assert/strict'
import test from 'node:test'
import type { Entity, Point } from '../../sdk/model.js'
import { planTraversal } from './index.ts'

const point = (x: number, z = 0, y = 0): Point => ({ x, y, z })
const actor = (id: number, pos: Point, team = 1, radius = 0.5): Entity => ({
  id, pos, team, radius, height: 1.8, velocity: point(0), immune: false
})
const caster = actor(73, point(0), 5)
const aim = point(10)
const span = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const mirror = (p: Point) => ({ ...p, x: -p.x })

test('选中走廊中最近对手，方向两侧、后方和盟友均参与对照', () => {
  const actors = [caster, actor(4, point(1, 1.1)), actor(5, point(-1)), actor(9, point(0.5), 5),
    actor(88, point(6)), actor(7, point(2, 0.25))]
  const dest = planTraversal(actors, aim, 'through', 9)
  assert.deepEqual(dest, point(3, 0.25))
  assert.deepEqual(planTraversal(actors.map(a => ({ ...a, pos: mirror(a.pos) })), mirror(aim), 'through', 9), mirror(dest))
})

test('同距按编号选择，顺序改变和免疫属性不改变结果', () => {
  const left = actor(9, point(3, -0.4)), right = { ...actor(302, point(3, 0.4)), immune: true }
  assert.deepEqual(planTraversal([caster, left, right], aim, 'through', 5), point(4, -0.4))
  assert.deepEqual(planTraversal([caster, right, left], aim, 'through', 5), point(4, -0.4))
  assert.deepEqual(planTraversal([caster, right], aim, 'through', 5), point(4, 0.4))
})

test('移动目标用当前帧脚底快照，同一编号移出走廊再换到另一侧', () => {
  const moving = { ...actor(22, point(2)), velocity: point(0, 2) }
  assert.deepEqual(planTraversal([caster, moving], aim, 'through', 4), point(3))
  const later = { ...moving, pos: point(2, moving.velocity.z) }
  assert.deepEqual(planTraversal([caster, later], aim, 'through', 4), point(0))
  assert.deepEqual(planTraversal([caster, { ...moving, pos: point(-2) }], point(-10), 'through', 4), point(-3))
})

test('距离按完整落点核算，恰在边界、脚底高差及超距', () => {
  const elevated = actor(99, point(2, 0, 4))
  assert.deepEqual(planTraversal([caster, elevated], aim, 'through', 5), point(3, 0, 4))
  assert.deepEqual(planTraversal([caster, elevated], aim, 'through', 4.999999), point(0))
  assert.deepEqual(planTraversal([caster, actor(2, point(3.5))], aim, 'through', 4), point(0))
})

test('最近候选远侧被占，取下一处可达落点；高架角色不会占用脚下', () => {
  const first = actor(51, point(2)), second = actor(10, point(3.5))
  assert.deepEqual(planTraversal([caster, first, second], aim, 'through', 6), point(4.5))
  assert.deepEqual(planTraversal([caster, first, second], aim, 'through', 4), point(0))
  const above = actor(12, point(3, 0, 2.5), caster.team)
  assert.deepEqual(planTraversal([caster, first, above], aim, 'through', 4), point(3))
})

test('起点重叠沿指定方向分开，无方向、无对手、零米与缺少施法者', () => {
  const overlap = actor(91, point(0), 1, 0.25)
  assert.deepEqual(planTraversal([caster, overlap], point(0, -1), 'through', 1), point(0, -0.75))
  assert.deepEqual(planTraversal([caster, overlap], point(0, 0, 3), 'through', 4), point(0))
  assert.deepEqual(planTraversal([caster], aim, 'through', 4), point(0))
  assert.deepEqual(planTraversal([caster, overlap], aim, 'through', 0), point(0))
  assert.throws(() => planTraversal([], aim, 'through', 4), RangeError)
  for (const value of [-1, NaN, Infinity]) assert.throws(() => planTraversal([caster], aim, 'return', value), RangeError)
})

test('穿过再返回保存时的起点，阶段间换位，输入可冻结', () => {
  const squad = [caster, actor(55, point(2))]
  const snapshot = structuredClone(squad)
  const anchor = Object.freeze({ ...caster.pos })
  const crossed = planTraversal(squad, aim, 'through', 3)
  const moved = [{ ...caster, pos: crossed }, { ...squad[1], pos: point(8) }]
  for (const a of moved) { Object.freeze(a.pos); Object.freeze(a) }
  Object.freeze(moved)
  assert.deepEqual(planTraversal(moved, point(-9), 'return', 2, anchor), point(1))
  assert.deepEqual(planTraversal(moved, aim, 'return', 3, anchor), anchor)
  assert.notEqual(planTraversal(moved, aim, 'return', 3, anchor), anchor)
  assert.deepEqual(planTraversal(moved, aim, 'return', 3), crossed)
  assert.deepEqual(squad, snapshot)
})

test('两个对手同位置，斜向相切的落点在平移后仍可达', () => {
  const start = point(100, 80), target = point(102, 82)
  const squad = [actor(7, start, 0), actor(24, target), actor(90, target)]
  const result = planTraversal(squad, target, 'through', 4)
  assert.ok(span(start, result) > 3.8)
  assert.ok(Math.abs(span(target, result) - 1) < 1e-13)
  assert.deepEqual(result, planTraversal([squad[0], squad[2], squad[1]], target, 'through', 4))
})

test('平移起点与三维斜向锚点，2048 组严格距离上限及镜像', () => {
  let seed = 1234
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  for (let i = 0; i < 2048; i++) {
    const start = point(300 * random() - 150, 300 * random() - 150, 12 * random() - 6)
    const finish = point(start.x + 10 * random() - 5, start.z + 10 * random() - 5, start.y + 4 * random() - 2)
    const limit = random() * 8
    const actors = [actor(7, start, 0), actor(91, finish)]
    const flipped = actors.map(a => ({ ...a, pos: mirror(a.pos) }))
    for (const mode of ['through', 'return'] as const) {
      const result = planTraversal(actors, finish, mode, limit, finish)
      const reflected = planTraversal(flipped, mirror(finish), mode, limit, mirror(finish))
      assert.ok(span(start, result) <= limit)
      assert.equal(span(mirror(result), reflected), 0)
      if (mode === 'return') assert.ok(Math.abs(span(start, result) - Math.min(limit, span(start, finish))) < 1e-12)
    }
  }
})
