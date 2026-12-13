import test from 'node:test'
import assert from 'node:assert/strict'
import {knee,visualFit,poseLayer,displayFrame} from './index.mjs'
import {segmentGap} from './gap.mjs'
import {sphereBoxGap} from '../index.mjs'
import {dist} from '../../../../actors/math.mjs'

const box={position:[0,0,0],size:[.2,.5,.2],rotation:[0,0,0,1]}

test('两端球离开箱子仍可能夹住箱角',()=>{
  const a=[-.16,0,.06],b=[-.06,0,.16]
  assert.ok(sphereBoxGap(a,.04,box)>0&&sphereBoxGap(b,.02,box)>0)
  assert.ok(segmentGap(a,b,.04,.02,box)<-.01)
  const reversed=segmentGap(b,a,.02,.04,box)
  assert.ok(Math.abs(reversed-segmentGap(a,b,.04,.02,box))<1e-7)
})

test('两骨膝解保持骨长，区分完全伸直和够不到',()=>{
  const a=[0,.8,0],b=[.1,.4,0],c=[0,0,0],h=[1,0,0]
  const d=[.01,0,.02],k=knee(a,b,c,d,h)
  assert.ok(Math.abs(dist(a,k)-dist(a,b))<1e-8&&Math.abs(dist(k,d)-dist(b,c))<1e-8)
  assert.equal(knee(a,b,c,[0,-.1,0],h),null)
  const straight=knee(a,[0,.4,0],c,c,h)
  assert.ok(dist([0,.4,0],straight)<1e-7)
})

function walking(offset=0){
  const joints={}
  for(const s of ['Left','Right']){
    const z=offset+(s==='Left'?0:.5)
    Object.assign(joints,{[s+'Thigh']:[0,.75,z],[s+'Shin']:[.1,.38,z],
      [s+'Foot']:[0,.04,z],[s+'Toes']:[.10,.02,z]})
  }
  const actors=Array.from({length:13},()=>({id:'performer',joints:structuredClone(joints)}))
  const boxes=actors.map((_,i)=>({...box,position:[.208,.1,offset+(i===6?0:1)]}))
  return {actors,boxes,sample:p=>({point:[p[0],0,p[2]],valid:true,unit:'m',normal:[0,1,0]}),
    fps:24,rig:{heel:.04,toe:.02},supports:[{side:'Left',start:5,end:7}],maxShift:.026}
}

test('横移场景不改结果，支撑期同一落点，另一只脚和源轨不变',()=>{
  const input=walking(),original=structuredClone(input.actors)
  const out=visualFit(input),shifted=visualFit(walking(-8))
  assert.deepEqual(original,input.actors)
  for(const [i,a] of out.entries()){
    const j=a.joints
    assert.deepEqual(j.RightFoot,original[i].joints.RightFoot)
    assert.ok(Math.abs(j.LeftFoot[0]-shifted[i].joints.LeftFoot[0])<1e-8)
    assert.ok(segmentGap(j.LeftFoot,j.LeftToes,.04,.02,input.boxes[i])>=.0003)
    assert.equal(j.LeftToes[1],.02)
  }
  assert.deepEqual(out[5].joints.LeftFoot,out[7].joints.LeftFoot)
  const layer=JSON.parse(JSON.stringify(poseLayer('version',original,out)))
  const frame={tick:6,actors:[original[6]],channels:{rigid:{proxy:'unchanged'}}}
  const view=displayFrame(frame,layer,'version')
  assert.deepEqual(view.actors[0],out[6])
  assert.equal(view.channels,frame.channels)
  assert.equal(displayFrame(frame,null,'version'),frame)
  assert.throws(()=>displayFrame(frame,layer,'other'),/已改变/)
})

test('限幅不足和无可靠地面时拒绝覆盖',()=>{
  const input=walking()
  assert.throws(()=>visualFit({...input,maxShift:.005}),/无连续可达/)
  assert.throws(()=>visualFit({...input,sample:()=>({valid:false})}),/缓坡/)
  assert.throws(()=>visualFit({...input,yawDegrees:40}),/参数/)
})
