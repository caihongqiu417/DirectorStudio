import test from 'node:test'
import assert from 'node:assert/strict'
import {captures} from '../casttrial/load.mjs'
import {measure,runs} from './check.mjs'
const home=process.env.SWIVEL_HOME

test('在相同三个导演包、相同持有时刻和道具位姿对照三种接触求解',{skip:!home},async()=>{
  const baseline=await measure(home,captures,'casttrial')
  const results=[]
  for(const set of runs){
    const current=await measure(home,set,'castfade')
    const counts=[]
    for(const [i,work] of current.entries()){
      const old=baseline[i]
      for(const [t,s] of work.states.entries()){
        const prior=old.states[t]
        for(const key of ['owner','tick','position','rotation','scale'])assert.deepEqual(s.row[key],prior.row[key])
        if(work.mode==='free')assert.equal(s.geometry,prior.geometry)
      }
      const {frames,intervals,unresolved,giver,receiver}=work.details
      counts.push([frames,intervals,unresolved,Math.round(giver.wristStepMm[0]*100),Math.round(receiver.wristStepMm[0]*100)])
    }
    results.push(counts)
  }
  assert.deepEqual(results,[[[0,0,0,13091,7209],[24,28,0,8677,13252],[52,57,47,9353,13419]],
    [[0,0,0,13091,7209],[23,28,0,10750,11564],[52,57,49,9874,8541]]])
})
