import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createTake } from '../../../index.mjs'

// Input tracks keep the authored prop. Retrieve the actual rigid output and
// release event from the public timeline before converting to Unity coordinates.
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const [edited, original] = process.argv.slice(2)
const source = read(edited)
const base = read(original)
const id = source.systems.rigid.releaseBody
const move = source.frames[0].actors.map(actor => {
  const before = base.frames[0].actors.find(a => a.id === actor.id)
  return actor.hands.left.palm[2] - before.hands.left.palm[2]
}).filter(n => Math.abs(n) > 1e-6)
if (move.length !== 1) throw new Error('This comparison needs one receiver translated along Z')
const timeline = createTake(source)
try {
  const frames = Array.from({length:timeline.length}, (_, i) => timeline.at(i))
  const event = type => frames.flatMap(f => f.events).find(e => e.type === type && e.body === id)?.tick
  const release = event('scene.detached')
  if (!Number.isInteger(release)) throw new Error('Missing release')
  const rows = frames.map(frame => {
    const b = frame.bodies.find(body => body.id === id)
    const [x,y,z] = b.position
    const [i,j,k,w] = b.rotation
    return {tick:frame.tick, position:{x:-x,y,z}, rotation:{x:i,y:-j,z:-k,w}}
  })
  console.log(JSON.stringify({edited,original,sha256:digest(edited),baseSha256:digest(original),
    id,release,fps:source.fps,moveZ:move[0],landed:event('scene.landed'),rows}))
} finally { timeline.dispose() }
