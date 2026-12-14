import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dist} from '../../../actors/math.mjs'
import {displayFrame,extract,motionCandidate,planPlacement} from './index.mjs'

function fixture(z,straight=false){
  const id='步行演员',boxId='道具',count=19
  const source={frames:[]},samples=[]
  const opts={id,boxId,fps:24,radii:{Right:.047,Left:.047}}
  for(let tick=0;tick<count;tick++){
    const joints={},proxies=[]
    for(const [s,x] of [['Left',0],['Right',-1]]){
      joints[s+'Thigh']=[x,.865,0]
      joints[s+'Shin']=[x+(straight?0:.15),.445,0]
      joints[s+'Foot']=[x,.045,0]
      joints[s+'Toes']=[x+.1,.02,0]
      proxies.push({actor:id,id:s,joint:s+'Shin',position:[x,.245,0],rotation:[1,0,0,0]})
    }
    const box={kind:'box',position:[straight?0:.17,.445,tick===9?z:1],size:[.1,.1,.1],rotation:[0,0,0,1]}
    const frame={tick,actors:[{id,joints}],bodies:[{id:boxId,proxies:[box]}],channels:{rigid:{proxies,contacts:[]}}}
    samples.push(extract(frame,opts))
    source.frames.push(frame)
  }
  return {source,samples,opts}
}

test('两侧箱角产生相反摆膝，髋、脚、脚尖和两段骨长保留',()=>{
  for(const sign of [-1,1]){
    const {source,samples,opts}=fixture(sign*.088)
    const layer=planPlacement(samples,opts)
    assert.ok(layer.legs.Left[9].after>=0)
    assert.equal(Math.sign(layer.legs.Left[9].point[2]),-sign)
    const motion=motionCandidate(source,layer)
    for(const f of source.frames){
      const view=displayFrame(f,layer),j=view.actors[0].joints,old=f.actors[0].joints
      assert.equal(view.channels,f.channels)
      assert.deepEqual(view.actors,motion.frames[f.tick].actors)
      for(const key of ['LeftThigh','LeftFoot','LeftToes','RightShin'])assert.deepEqual(j[key],old[key])
      for(const k of ['LeftThigh','LeftFoot'])assert.ok(Math.abs(dist(j[k],j.LeftShin)-dist(old[k],old.LeftShin))<1e-9)
      assert.equal(old.LeftShin[2],0)
    }
    assert.deepEqual(motionCandidate(source,layer,0),source)
  }
})

test('完全伸直时报告未解决的穿插，道具或演员改动后拒绝套用旧轨',()=>{
  const {source,samples,opts}=fixture(.088,true)
  const layer=planPlacement(samples,opts)
  assert.ok(layer.legs.Left[9].after<0)
  assert.deepEqual(motionCandidate(source,layer),source)
  const changed=structuredClone(source.frames[9])
  changed.channels.rigid.proxies[0].position[0]+=.01
  assert.throws(()=>displayFrame(changed,layer),/受力状态/)
  source.frames[9].bodies[0].proxies[0].position[0]+=1
  assert.throws(()=>displayFrame(source.frames[9],layer),/箱体/)
  source.frames[9].actors[0].joints.LeftFoot[0]+=1
  assert.throws(()=>motionCandidate(source,layer),/轨道/)
})

test('受力帧和帧内已分离的碰撞都限制新增间隙',()=>{
  const {samples,opts}=fixture(.088)
  for(const touch of [true,false]){
    const leg=samples[9].legs.Left
    leg.touch=touch
    leg.impulse=2
    const layer=planPlacement(samples,{...opts,contactSlackMM:0})
    const node=layer.legs.Left[9]
    assert.ok(node.after<=0&&node.after>node.before)
    assert.throws(()=>planPlacement(samples,{...opts,contactSlackMM:-1}),/间隙/)
  }
})
