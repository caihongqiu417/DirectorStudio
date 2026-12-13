import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createSystemSet } from '../../../index.mjs'

// A control experiment. Only the two last poses are observed. All subsequent
// positions below are predictions, not the hidden prop in the unkeyed control.
const [folder, takes] = process.argv.slice(2)
const read = file => JSON.parse(readFileSync(join(folder, file + '.json'), 'utf8'))
const output = {}
const controls=read('input').jobs.find(job=>job.windows)
const lengths=controls?.lengths ?? [6,8]
for (const key of ['0', '1']) {
  const config = JSON.parse(readFileSync(resolve(takes ?? join(folder,'../../../ensemble02'),
    key+'.moved.take.json'), 'utf8')).systems.rigid
  for (const variant of controls ? ['cut', ...lengths.map(n=>'retreat'+n), 'retreatAuthor'] : ['read']) {
    const sample = read(key+'-'+variant)
    const {release:r, fps, forward, prop:id} = sample
    const {rigid} = createSystemSet({rigid:config})
    if (config.releaseBody !== id || !forward[r-1].contact || forward[r].contact)
      throw new Error('The last held frame changed')
    const rows = []
    let launch, landed
    try {
      for (let tick=r-2; tick<forward.length + fps; ++tick) {
        const bodies = []
        if (tick < r) {
          const {position:p,rotation:q} = forward[tick]
          bodies.push({id,position:[-p.x,p.y,p.z], rotation:[q.x,-q.y,-q.z,q.w]})
        }
        // R-1 is the final constrained instant. Integrate once for the R pose.
        const out = rigid.step({tick, dt:1/fps, bodies, channels:{},
          events:tick===r-1 ? [{type:'grasp.release',bodyId:id,tick}] : []})
        for (const event of out.events ?? []) {
          if (event.type === 'scene.detached') launch=event
          if (event.type === 'scene.landed') landed=event
        }
        if (tick>=r) rows.push({tick,pose:out.bodies.find(b=>b.id===id)})
        if (landed && tick>=forward.length-1) break
      }
      if (!launch || !landed) throw new Error('Missing release or ground contact')
      output[sample.label] = {launch,landed,rows,remaining:forward.length-r,
        afterLanding:forward.length-1-landed.tick, projected:true}
    } finally { rigid.dispose() }
  }
}
writeFileSync(join(folder,'landing.json'),JSON.stringify(output,null,2),{flag:'wx'})
