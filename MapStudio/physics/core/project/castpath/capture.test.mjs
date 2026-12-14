import test from 'node:test'
import assert from 'node:assert/strict'
import {sets} from './sets.mjs'
import {paths} from './load.mjs'

const home=process.env.SWIVEL_HOME
test('两轮另存重开、持有时段和手面复核，分开量腕和肘的帧间步长',{skip:!home},async()=>{
  const runs=[]
  for(const set of sets){
    const counts=[]
    for await(const {before,after,propMm} of paths(home,set)){
      assert.equal(propMm,0)
      assert.deepEqual(before.frames,after.frames)
      assert.deepEqual(before.hands,after.hands)
      assert(after.wrist.step.value<before.wrist.step.value)
      counts.push([after.frames.length,after.intervals.length,after.unresolved,
        Math.round(after.retreat.value*100),Math.round(after.wrist.step.value*100)])
    }
    runs.push(counts)
  }
  assert.deepEqual(runs,[
    [[15,23,0,19219,7173],[43,50,47,18291,6733]],
    [[15,23,0,4216,7173],[43,50,47,3766,6733]]])
})
