import test from 'node:test'
import assert from 'node:assert/strict'
import {kineticsAt} from '../sdk/kinetics.mjs'

const kinds=['ready','cast','charge','impact','brace','evade','drive']
test('seekable action layers use seconds and blend to a common hand pose at cuts',()=>{
  const rest=kineticsAt({kind:'ready',t:0,duration:1,stance:1})
  for(const [i,kind] of kinds.entries()){
    const cue={kind,duration:1.6,accent:.7,side:i%2?1:-1}
    for(const t of [-1,0,cue.duration,2]){
      assert.equal(kineticsAt({...cue,t}),null)
      assert.equal(JSON.stringify(kineticsAt({...cue,t,stance:1})),JSON.stringify(rest))
    }
    const release=kineticsAt({...cue,t:.7})
    for(const fps of [24,30,60]){
      for(let frame=0;frame<fps*cue.duration;frame++){
        const pose=kineticsAt({...cue,t:frame/fps,stance:1},{step:{phase:frame/(fps*cue.duration)}})
        for(const [k,value] of Object.entries(pose))if(k!=='arms')assert(Number.isFinite(value),k)
        for(const {upper,lower,open} of pose.arms){
          for(const vector of [upper,lower])assert(Math.abs(Math.hypot(...vector)-1)<1e-6)
          assert(open>=0&&open<=1)
        }
      }
      assert.deepEqual(kineticsAt({...cue,t:.7}),release)
    }
  }
})

test('weight shift leads release, reaction follows contact and mirroring swaps arms',()=>{
  const at=(kind,t,side=1)=>kineticsAt({kind,t,duration:1.65,accent:.8,side})
  const back=at('cast',.51),burst=at('cast',.8),mirrored=at('cast',.8,-1)
  assert(back.z<0&&burst.z>0&&burst.turn<0&&back.turn>0)
  assert(burst.arms[0].lower[2]>.9)
  assert(near(burst.arms[0].lower[0],-mirrored.arms[1].lower[0]))
  assert(near(burst.roll,-mirrored.roll))
  assert(at('evade',.8).drop>.15)
  assert(at('drive',.8).lean>.38)
  assert(at('impact',.78).lean>0&&at('impact',.93).lean<-.29)
  assert(at('impact',1.15).lean>0)
  const follow=kineticsAt({kind:'cast',duration:4,accent:.8,t:2})
  assert(follow.arms.every(arm=>arm.upper[1]<-.5),'a long cue settles instead of winding up twice')
  function near(a,b){return Math.abs(a-b)<1e-8}
})

test('non-action frames and corrupt optional timing leave the baseline pose intact',()=>{
  for(const input of [null,{}, {kind:'talk',duration:1,t:.5}, {kind:'cast',duration:0,t:1},
    {kind:'cast',duration:2,t:1,accent:NaN},{kind:'drive',duration:1,t:.5,air:Infinity}]){
    assert.equal(kineticsAt(input),null)
  }
})
