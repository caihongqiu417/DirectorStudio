// Run from an empty consumer project after installing the packed SDK.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Session } from '@director-studio/world-sdk'
import schema from '@director-studio/world-sdk/schema' with { type: 'json' }
import { demo, tryRoad } from './preview.mjs'

test('declining the first proposal leaves the blank project untouched', async () => {
  const session = await demo(({ before, proposal, current, next }) => {
    assert.equal(before.nodes.length, 0)
    assert.equal(current.status, '尚未铺路')
    assert.deepEqual(proposal.diff.added, ['road'])
    assert.equal(next.status, '试走通过')
    // No explicit confirmation.
  })
  assert.equal(session.revision, 0)
  assert.equal(session.world.nodes.length, 0)
  assert.equal(session.canUndo, false)
  assert.equal(session.preview, undefined)
})

test('discard obstruction, lock the road, discard undo and reload only approved data', async () => {
  const decisions = [true, false, true, false]
  const steps = []
  const session = await demo(step => {
    steps.push(step)
    return decisions.shift()
  })
  assert.equal(steps.length, 4)
  assert.equal(steps[1].current.status, '试走通过')
  assert.equal(steps[1].next.reason.blocker, 'stone')
  assert.equal(steps[2].before.nodes.length, 1)
  assert.equal(steps[3].proposal.mode, 'undo')
  assert.equal(steps[3].before.nodes[0].locked, true)
  assert.equal(steps[3].proposal.world.nodes[0].locked, false)
  assert.equal(session.revision, 2)
  assert.equal(session.world.nodes[0].locked, true)
  assert.throws(() => session.approve(steps[3].proposal.id), /过期/)
  assert.throws(() => session.propose([{ op: 'delete', id: 'road' }]), /锁定/)
  assert.throws(() => session.propose([
    { op: 'lock', id: 'road', value: false }, { op: 'delete', id: 'road' },
  ]), /锁定/)

  const saved = JSON.stringify(session.world)
  const restored = new Session(JSON.parse(saved))
  assert.equal(restored.world.format, schema.properties.format.const)
  assert.deepEqual(restored.world, session.world)
  const trial = tryRoad(restored.world)
  assert.ok(Math.abs(trial.metres - 12) < 1e-6)
  assert.ok(trial.endError < 1e-6 && trial.maxError < 1e-6)
})

test('confirming undo removes only the last accepted change', async () => {
  const decisions = [true, true, false, true]
  const session = await demo(({ before, proposal, current, next }) => {
    if (proposal.mode === 'undo') {
      assert.equal(before.nodes.length, 2)
      assert.deepEqual(proposal.diff.removed, ['stone'])
      assert.equal(current.reason.blocker, 'stone')
      assert.equal(next.status, '试走通过')
    }
    return decisions.shift()
  })
  assert.equal(session.revision, 3)
  assert.equal(session.world.nodes.length, 1)
  assert.equal(session.canRedo, true)
  const redo = session.redo()
  assert.equal(tryRoad(redo.world).reason.blocker, 'stone')
  assert.equal(tryRoad(session.world).status, '试走通过')
  session.discard(redo.id)
  assert.equal(session.revision, 3)
})
