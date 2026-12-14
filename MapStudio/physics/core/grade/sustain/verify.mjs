import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {sustain,signature,grounded,followThrough} from './index.mjs'
import {adjustWalk} from '../edit.mjs'
import {trace} from './trace.mjs'

const [dir,run,aForward,aReverse]=process.argv.slice(2)
const read=async (p,key)=>JSON.parse(await readFile(join(p,key+'.json'),'utf8'))
const report=await read(run,'report')
const ref=await read(dir,'forward.take')
const {actor:id,crate:boxId}=ref.metadata.port.extras

// A freshly solved route that passes well clear of the original obstacle
// must not receive the suggested braking or torso response.
const clear=adjustWalk(ref,{id,value:[.38,0,0]})
delete clear.metadata.recouple
const preview=await sustain(clear,{id,boxId,signature:await signature(clear)},null,trace)
assert.equal(preview.original.pressure.loaded,0)
assert.equal(preview.result,undefined)
console.log('空过走位未触发重定时',await signature(clear),'箱体自移毫米',preview.original.measured.stats.travel)

for(const [name,folder] of [['forward',aForward],['reverse',aReverse]]){
  const take=await read(run,name+'.take'),raw=await read(run,name)
  const before=await read(dir,name+'.take')
  const {phase}=take.metadata.sustain
  const record=report.cases[name]
  assert.equal(record.original.source,await signature(before))
  assert.equal(record.phase,await signature(phase))
  assert.equal(record.final.source,await signature(take))
  assert.equal(record.proof,await signature(raw))
  assert.ok(record.replay&&record.boneMM<1e-5)
  assert.deepEqual(take.systems,before.systems)
  const baseline=grounded(before,id,phase).project
  assert.equal(await signature(baseline),record.driver.source)
  const driver=await trace(baseline,{id,boxId})
  const rebuilt=followThrough(baseline,driver.raw)
  assert.equal(await signature(rebuilt),record.final.source)
  const replay=await trace(rebuilt,{id,boxId})
  const saved=await read(run,name+'.hits')
  assert.deepEqual(replay.hits,saved)
  assert.equal(await signature(replay.raw),record.proof)
  console.log(name,'复算一致，最长连续子步',replay.pressure.longest,'累计冲量',replay.pressure.total)
  if(folder){
    const summary=await read(folder,'summary'),strict=await read(folder,'strict')
    assert.equal(summary.source,record.final.source)
    assert.equal(summary.proof,record.proof)
    assert.equal(summary.sampled.samples,(record.frames-1)*take.systems.rigid.hz/take.fps+1)
    console.log('独立复核',summary.sampled.closest.gapMM,'对应部位脱离',summary.impulses.directSeparatedSteps,
      '联合时窗毫秒',Object.fromEntries([1,3,5].map(limit=>[limit,strict[limit].longestMS])))
  }
}
