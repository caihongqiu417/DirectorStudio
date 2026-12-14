import {test} from 'node:test'
import assert from 'node:assert/strict'
import {choose,choices} from '../model.mjs'
import {measured} from '../angle/preview.mjs'
import {selectedLayer} from '../performance/overlay.mjs'

const frame=t=>({tick:t,position:[0,t,0],rotation:[0,0,0,1],actors:[{id:'a'},{id:'b',joints:{w:[0,1,t]}}]})
function fixture(){
  const angle={edit:{propId:'p'},copy:'angle',held:[frame(0),frame(1)]}
  const retreat={...structuredClone(angle),edit:{propId:'p',receiver:[{}]},clear:true,fps:30,metrics:[0,1,2],
    source:'angle',copy:'retreat',sweep:{copy:'retreat'}}
  retreat.held[1].actors[1].joints.w[1]=2
  return {fps:30,native:{kind:'handoff',id:'p',samples:[],active:{link:'cue',angle:angle.edit,start:2,
    landing:'convex@1'},angle,retreat,review:{copy:'angle'},ease:{},retreatEase:{track:'fresh'}},
    frames:[...angle.held.map(f=>({actors:f.actors,bodies:[{id:'p',position:f.position,rotation:f.rotation}]})),
      {actors:[{id:'a'},{id:'b'}],bodies:[]}],systems:{rigid:{referenceRelease:[1,2]}}}
}
const action={action:'retreat',id:'p'}
test('退手只替换有测量的持有帧，保持原释放轨迹和原稿，不能重复追加',()=>{
  const source=fixture(),original=structuredClone(source)
  const take=choose(source,action)
  assert.deepEqual(source,original)
  assert.deepEqual(take.frames.at(-1),original.frames.at(-1))
  assert.deepEqual(take.systems,source.systems)
  assert.equal(take.frames[1].actors[1].joints.w[1],2)
  assert.equal(measured(take.native).copy,'retreat')
  assert.equal(selectedLayer(take.native).track,'fresh')
  assert.throws(()=>choose(take,action))
})
test('测量失效、演员调换、旧联动未撤销或道具移动时拒绝应用',()=>{
  for(const change of [n=>n.retreat.source='other',n=>n.active.start++,n=>n.active.performance='stale',
    n=>n.retreat.held[0].actors.reverse(),n=>n.retreat.held[0].position[2]++,n=>n.retreat.fps++]){
    const take=fixture()
    assert(choices(take).some(x=>x.action==='retreat'))
    change(take.native)
    assert.throws(()=>choose(take,action))
  }
})
