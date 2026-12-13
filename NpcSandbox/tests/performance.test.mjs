import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {performanceAt,attitude} from '../sdk/performance.mjs'
import {blockingAt,contacts} from '../sdk/blocking.mjs'
import {mix} from '../app/audio.mjs'

const base=JSON.parse(readFileSync(new URL('../examples/letter.take.json',import.meta.url)))
test('口型只跟随发声者，旁听者仍然接戏。倒拖不积累姿势',()=>{
  const c={...base.cues[0],text:'你真的要走？',action:'speak'}
  const take={...base,cues:[c]}
  assert.equal(attitude(c),'ask')
  const first=performanceAt(take,19,c.actor)
  let jaw=0,brow=0,hand=0
  for(let f=0;f<c.frames;f++){
    const a=performanceAt(take,f,c.actor),b=performanceAt(take,f,c.target)
    assert.equal(b.jaw,0)
    jaw=Math.max(jaw,a.jaw);brow=Math.max(brow,b.brow)
    hand=Math.max(hand,a.gesture?.weight||0)
  }
  assert.ok(jaw>.1&&brow>.1&&hand>.1)
  assert.deepEqual(performanceAt(take,19,c.actor),first)
  assert.equal(performanceAt({...take,cues:[{...c,attitude:'still'}]},19,c.actor).gesture,null)
})
test('走近和后退以米为单位，支撑脚在接触帧保持静止，越界动作不播空脚步',()=>{
  const beat={...base.cues[0],frame:0,action:'approach',text:'',pcm:'',frames:36}
  const take={...base,cues:[beat],frames:36}
  const i=take.cast.findIndex(c=>c.id===beat.actor)
  for(const action of ['approach','retreat']){
    const testTake={...take,cues:[{...beat,action}]}
    for(const spread of [1,1.22]){
      const poses=Array.from({length:37},(_,f)=>blockingAt(testTake,f,spread)[i])
      for(const [j,contact] of contacts.entries()){
        for(let f=Math.ceil(contact*30);f<36;f++){
          const pos=poses[f],foot=pos.step.swing[j]
          assert.ok(Math.abs(pos.x+foot.x-poses[36].x)<1e-7)
          assert.ok(foot.y<1e-6)
        }
      }
    }
  }
  const blocked={...take,cues:[beat,{...beat,frame:36}],frames:72}
  const idle={...blocked,cues:[beat,{...beat,frame:36,action:'listen'}]}
  assert.equal(blockingAt(blocked,36)[i].step,null)
  assert.deepEqual(mix(blocked),mix(idle))
})
