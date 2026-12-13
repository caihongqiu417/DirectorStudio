import { readFile } from 'node:fs/promises'
import { projectSchema } from '../../sdk/document.js'
import { checkCast } from '../../sdk/kit.js'
import { createRuntime } from '../../sdk/runtime.js'
import { playback } from './fixtures.js'

// The saved inputs are ordinary project@1 documents. Print the observable
// scheduling and spatial data even after an SDK fix changes the result.
const runtime = await createRuntime(await readFile('public/runtime.wasm'))
for (const name of ['thaw', 'windup', 'gap']) {
  const p = projectSchema.parse(JSON.parse(await readFile('contrib/scenarios/' + name + '.skillproject', 'utf8')))
  const seq = playback(runtime, p)
  const frame = seq.sample(2)
  console.log(JSON.stringify({
    project: name, sampleFrame: 2 * p.fps, fps: p.fps,
    casts: seq.casts.map(c => ({ id: c.skill.id, start: c.start,
      releaseTargetX: c.actors[1].pos.x, releaseTargetSpeedX: c.actors[1].velocity.x })),
    targetX: frame.motion.find(a => a.target === p.actors[1].id)!.pos.x,
    contacts: frame.contacts.map(c => ({ shot: c.shot, time: c.time, target: c.target, x: c.pos.x })),
    secondCastBlockedBy: checkCast(p.skills[1], p.actors[0].id, 2, seq.casts, frame.statuses) ?? null,
  }))
}
