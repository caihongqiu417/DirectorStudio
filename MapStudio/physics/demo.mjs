import {writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createTake, scene} from './index.mjs'

// 无需外部资产。水面位于 Y=0，池底位于 Y=-0.6。改动质量后重算同一落点
export function dropTake(mass = 1.8) {
  const fps = 24, duration = fps * 4
  const ball = {id:'ball', position:[0, .47, 0], mass}
  const pool = {id:'pool', position:[0, -.65, 0]}
  const stage = {
    fps, duration, revision:'pool-' + mass, markers:[], events:[], interactions:[],
    bodies:[pool,ball].map(body => ({
      ...body, rotation:[0,0,0,1], anchors:[], surfaces:[], material:{}, collision:'solid',
      proxies:[{
        id:body.id + '/shape', local:[0,0,0],
        ...(body === ball ? {kind:'sphere', size:[.2,.2,.2]} : {kind:'box', size:[2,.1,2]})
      }]
    }))
  }
  const {bodies, skipped} = scene.rigidInputs(scene.sampleScene(stage))
  if (skipped.length) throw Error('Missing collision shape')
  bodies.find(b => b.id === ball.id).mode = 'dynamic'
  return {
    format:'cine/take@1', fps, interval:12, dynamicIds:[ball.id],
    frames:Array.from({length:duration}, () => ({})),
    systems:{
      scene:{scene:stage},
      rigid:{bodies, hz:144},
      environment:{
        probes:[{id:'probe', body:ball.id, radius:.1, mass}],
        surfaces:[{id:'water', kind:'water', bounds:[-1,-1,1,1], depth:.6, drag:1.2}]
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const project = dropTake()
  const take = createTake(project)
  try {
    const rows = Array.from({length:take.length}, (_,tick) => take.at(tick))
    const wet = rows.find(frame => frame.channels.environment.contacts.length)
    const last = rows.at(-1)
    const ball = last.bodies.find(b => b.id === 'ball')
    if (!wet || ball.position[1] < -.1) throw Error('Float did not settle at the surface')
    console.log(JSON.stringify({fps:take.fps, frames:take.length, firstWaterTick:wet.tick,
      finalHeightM:ball.position[1], buoyancyN:last.channels.environment.contacts[0]?.buoyancy}))
    if (process.argv[2]) {
      // 仅保存可编辑源工程。用户已有的同名文件保持不变
      await writeFile(resolve(process.argv[2]), JSON.stringify(project, null, 2) + '\n', {flag:'wx'})
    }
  } finally { take.dispose() }
}
