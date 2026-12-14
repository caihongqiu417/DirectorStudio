import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dist} from '../../../actors/math.mjs'
import {episodes,envelope,adjust} from './envelope.mjs'
import {guard} from './guard.mjs'

function sample(side,sign){
  const other=side==='Left'?'Right':'Left'
  const take={fps:24,frames:[],metadata:{grade:{supports:[{side:other,start:0,end:12}]}}}
  const raw={frames:[]},rows=[]
  for(let i=0;i<=12;i++){
    const knee=[2+sign*.025*i,.42,1]
    const joints={[side+'Shin']:knee,[side+'Thigh']:[2,.8,1],[side+'Foot']:[2,.1,1],
      [side+'Toes']:[2,.1,1+sign*.08],[other+'Foot']:[2,.1,.8]}
    take.frames.push({actors:[{joints,rotations:{}}]})
    raw.frames.push({legs:{[side]:{knee}},box:{position:[2+sign*.4,.22,1]}})
    rows.push({timeFrame:i,bones:{[side+'Shin']:2,[side+'Thigh']:i===6?-18:2,
      [other+'Shin']:5,[other+'Thigh']:6},impulse:{[side+'Thigh']:i===6?.3:0}})
  }
  return {take,raw,rows,other}
}

test('大腿单独进入也触发，换侧和反向保留骨长与承重脚',()=>{
  for(const side of ['Left','Right'])for(const sign of [1,-1]){
    const {take,raw,rows,other}=sample(side,sign)
    const [event]=episodes(take,raw,rows)
    assert.equal(event.side,side)
    assert.equal(event.stance,false)
    assert.equal(event.time,6)
    assert.equal(event.axis[0],sign)
    const plan=envelope(take,event)
    const saved=envelope(take,event,{lateral:-.4})
    assert.deepEqual(JSON.parse(JSON.stringify(saved)),saved)
    const out=adjust(take,plan)
    assert.notDeepEqual(out.frames,take.frames)
    for(const [i,f] of out.frames.entries()){
      const a=f.actors[0].joints,b=take.frames[i].actors[0].joints
      const chain=['Thigh','Shin','Foot','Toes'].map(k=>side+k)
      for(const [idx,k] of chain.slice(1).entries()){
        const prev=chain[idx]
        assert(Math.abs(dist(a[prev],a[k])-dist(b[prev],b[k]))<1e-10)
      }
      assert.deepEqual(a[other+'Foot'],b[other+'Foot'])
    }
  }
})

test('无负荷、无可见交叠和双支撑拒绝误改',()=>{
  const {take,raw,rows}=sample('Right',1)
  const [event]=episodes(take,raw,rows)
  assert.throws(()=>envelope(take,event,{gain:NaN}),/参数/)
  rows[6].impulse={}
  assert.equal(episodes(take,raw,rows).length,0)
  rows[6].impulse={RightThigh:.4}
  rows[6].bones.RightThigh=0
  assert.equal(episodes(take,raw,rows).length,0)
  take.metadata.grade.supports.push({side:'Right',start:0,end:12})
  assert.throws(()=>adjust(take,envelope(take,event)),/承重/)
})

test('避免单点进步遮盖全片占积恶化或提前卸力',()=>{
  const base={minSoleMM:0,maxStanceMM:1,driftMM:.2,move:{peaks:{supportMM:{value:0}}},
    whole:{volumeCC:30,ccSeconds:5},peak:{gapMM:-11},early:{ns:2,ccSeconds:.2},airNs:1,
    endsMM:4,terminal:{volumeCC:8,ccSeconds:1,segments:[[1,6]]},windows:[]}
  const trial={...base,whole:{volumeCC:31,ccSeconds:4},terminal:{volumeCC:7,ccSeconds:.9,segments:[[1,5.5]]},peak:{gapMM:-6}}
  assert.deepEqual(guard(base,trial).reasons,['全片峰值占积增大','收势提前失去推力'])
  assert.equal(guard(base,trial).previewOnly,true)
})
