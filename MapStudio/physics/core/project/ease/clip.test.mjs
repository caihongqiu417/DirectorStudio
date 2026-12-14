import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compileRelease,fromCapture} from './clip.mjs'
import {applicable,selectedLayer} from '../performance/overlay.mjs'

const id={copy:'1'.repeat(64),actor:'giver',side:'Left',cueId:'a',exchange:1,lastHeld:4,fps:24}
const raw={x:0,y:0,z:0,w:1}
const held={x:0,y:.6,z:0,w:.8}
const samples=()=>Array.from({length:28},(_,tick)=>({tick,occupied:tick<=4,
  joints:['a','b','c'].map(id=>({id,raw,rotation:tick<=4?held:raw}))}))

test('通过帧率决定缓出时间，只改对应的指骨，保留左右手和作者原始键',()=>{
  for(const [fps,side,length] of [[24,'Left',5],[60,'Right',14],[30,'Right',7]]){
    const input=samples(),copy=structuredClone(input)
    const clip=compileRelease({...id,side,fps},input)
    assert.deepEqual(input,copy)
    assert.equal(clip.side,side)
    assert(clip.frames.every(f=>!f.armActive))
    const active=clip.frames.filter(f=>f.fingers.active)
    assert.equal(active.length,length)
    assert.equal(active[0].tick,id.lastHeld+1)
    for(const [i,f] of active.entries()){
      assert.equal(f.fingers.joints.length,3)
      assert(f.fingers.weight<(i===0?1:active[i-1].fingers.weight))
      assert.deepEqual(f.fingers.joints[1].raw,raw)
    }
  }
})

test('短时重新抓握后不恢复旧缓出，跳帧、占用状态缺失和通道错位不能带入',()=>{
  const input=samples()
  input[7].occupied=true
  const result=compileRelease(id,input)
  assert.deepEqual(result.frames.filter(x=>x.fingers.active).map(f=>f.tick),[5,6])
  for(const mutate of [a=>a.splice(1,1),a=>delete a[8].occupied,a=>a[5].occupied=true,
    a=>a[4].occupied=false,a=>a[6].joints[1].id='other']){
    const broken=samples()
    mutate(broken)
    assert.throws(()=>compileRelease(id,broken))
  }
})

test('换角度时必须重新实采，不能复用落地版轨道或冒用旧肘部键',()=>{
  const ease={clip:compileRelease(id,samples()),rows:[{tick:5}]}
  const native={angle:{copy:id.copy,exchange:id.exchange},active:{angle:{},landing:'convex@1',start:5,link:'a'},
    review:{copy:id.copy},combined:{clip:{copy:'2'.repeat(64)}},ease}
  assert.equal(selectedLayer(native),ease)
  assert(applicable(native))
  for(const change of [n=>delete n.ease,n=>n.ease.clip.frames[3].armActive=true,
    n=>n.ease.rows[0].tick=3,n=>n.angle.copy='2'.repeat(64),n=>n.active.start++]){
    const n=structuredClone(native)
    change(n)
    assert(!applicable(n))
  }
})

test('采样必须匹配递出方手腕与唯一一次指定交接',()=>{
  const wrist={x:1,y:1,z:2}
  const hand={actor:id.actor,hand:id.side,wrist,rotation:raw}
  const states=samples().map(({tick,joints,occupied})=>({
    row:{tick,hands:[hand],owner:occupied?id.actor:null},
    arm:{wrist,wristRotation:raw},fingers:{active:occupied,joints}}))
  const cue={id:'a',frame:1,giver:id.actor,giverHand:id.side,missOnPurpose:true,carryEnd:5}
  const doc={handoffs:[cue],duration:states.length,fps:24}
  assert.deepEqual(fromCapture(id.copy,doc,states,'a'),compileRelease(id,samples()))
  assert.throws(()=>fromCapture(id.copy,{...doc,handoffs:[cue,cue]},states,'a'))
  states[1].arm.wrist={...wrist,x:0}
  assert.throws(()=>fromCapture(id.copy,doc,states,'a'),/递出手/)
})
