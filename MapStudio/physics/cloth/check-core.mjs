// 可选的主线装配回归。与独立逐帧记录比较，核查检查点以前、以后和淘汰后的跳转。
import assert from 'node:assert/strict'
import { readFileSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTimeline } from '../core/index.mjs'
import { createSystem } from './index.mjs'
import { sample } from './takes.mjs'
import { reviewFolder } from './record.mjs'

const dir=reviewFolder(), report=[]
for (const type of ['panel','line']) {
  const {config,frames,shot,fps}=JSON.parse(readFileSync(join(dir,'original-'+type+'-track.json'),'utf8'))
  const timeline=createTimeline({fps,length:frames.length,interval:30,maxCheckpoints:4,
    systems:{cloth:createSystem(config)}, sample:tick=>sample(shot,tick,fps)})
  try {
    for (const tick of [64,81,161,75,51,0,46]) {
      const f=timeline.at(tick)
      assert.deepEqual(f.actors,frames[tick].frame.actors)
      assert.deepEqual(f.bodies,frames[tick].frame.bodies)
      assert.deepEqual(f.channels.cloth.items.map(({id,vertices,metrics})=>({id,vertices,metrics})),frames[tick].items)
      report.push({type,tick,checkpoints:timeline.checkpoints})
    }
  } finally { timeline.dispose() }
}
writeFileSync(join(dir,'core.json'),JSON.stringify(report,null,2))
console.log(report.length,'matches')
