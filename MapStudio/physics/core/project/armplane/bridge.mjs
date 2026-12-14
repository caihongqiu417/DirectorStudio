// Compare the independent JS implementation and the Python forecasts in memory.
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { armSample, target } from '../exchange/solver.mjs'
import { swivel } from '../swivel/index.mjs'

const [host, fit] = process.argv.slice(2)
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
const flip = ([x, y, z, w]) => [x, -y, -z, w]
const angle = (a, b) => {
  // Either sign represents the same unit quaternion.
  const normal = q => q.map(x => x / Math.hypot(...q))
  const x = normal(a), y = normal(b)
  const chord = Math.min(distance(x, y), distance(x.map(v => -v), y))
  return 4 * Math.asin(Math.min(chord / 2, 1)) * 180 / Math.PI
}
for (const k of ['0', '1']) {
  const read = (base, ext) => readFile(join(base, k + '.' + ext))
  const meta = JSON.parse(await read(fit, 'analysis.json'))
  const bytes = await read(fit, 'pole.json')
  const plan = JSON.parse(bytes)
  const world = await read(host, 'world.json')
  assert.equal(plan.copy, hash(await read(host, 'directorpack')))
  assert.equal(meta.capture.copy, plan.copy)
  assert.equal(meta.target, hash(bytes))
  assert.equal(meta.capture.files['world.json'], hash(world))
  const {frames} = JSON.parse(world)
  assert.equal(plan.frames.length, frames.length)
  let errorMM = 0, errorDeg = 0
  for (const [i, frame] of frames.entries()) {
    assert.equal(plan.frames[i].tick, frame.tick)
    const arm = armSample(frame.actors.find(actor => actor.id === meta.actor), meta.side)
    const old = structuredClone(arm)
    const moved = swivel(arm, -plan.frames[i].radians)
    assert.deepEqual(arm, old)
    assert.deepEqual(moved.hand, old.hand)
    assert.deepEqual(moved.upper.p, old.upper.p)
    errorMM = Math.max(errorMM, 1000 * distance(moved.lower.p, target(meta.elbowMeters[i])))
    errorDeg = Math.max(errorDeg, angle(moved.upper.q, flip(meta.upperXYZW[i])),
      angle(moved.lower.q, flip(meta.forearmXYZW[i])))
  }
  console.log({k, frames: frames.length, errorMM, errorDeg})
  assert(errorMM < 1e-7 && errorDeg < 1e-7)
}
