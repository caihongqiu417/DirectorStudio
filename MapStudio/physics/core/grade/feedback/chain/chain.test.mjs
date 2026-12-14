import test from 'node:test'
import assert from 'node:assert/strict'
import {add,axisAngle,dist,mix,mul,rotate,sub,unit} from '../../../../actors/math.mjs'
import {segmentGap} from '../../recheck/fit/gap.mjs'
import {sampleRig} from './sample.mjs'
import {fitRig} from './fit.mjs'
import {intrusionBound} from './bound.mjs'
import {closest} from './metrics.mjs'

const box={position:[0,.4,0],size:[.46,.3,.42],rotation:[0,0,0,1]}
const leg={hip:[0,.8,0],knee:[.04,.4,0],ankle:[0,0,0]}
const inside=(l,b,hipMM=0,ankleMM=0)=>intrusionBound(l,b,{hipMM,ankleMM})

test('刚体整体平移或旋转不改变中心轴必穿下界',()=>{
  const rotation=axisAngle(unit([1,2,3]),.78)
  const move=v=>add([.33,.18,-.75],rotate(rotation,v))
  const moved=Object.fromEntries(Object.entries(leg).map(([k,v])=>[k,move(v)]))
  const value=inside(leg,box,20,4)
  const next=inside(moved,{...box,position:move(box.position),rotation},20,4)
  assert.ok(value.depthMM>0)
  assert.ok(Math.abs(value.depthMM-next.depthMM)<1e-8)
  assert.equal(inside(leg,{...box,position:[2,3,4]}).depthMM,0)
  assert.throws(()=>inside(leg,box,-1),/上限/)
})

test('任意方向的定长膝盖和关节误差均满足保守下界',()=>{
  const proof=inside(leg,box,20,4)
  assert.ok(proof.depthMM>0)
  for(let i=0;i<120;i++){
    const q=axisAngle([0,1,0],i*.2)
    const tilt=axisAngle([1,0,0],.018*Math.sin(i))
    const shift=mul(unit([Math.sin(i),.3,Math.cos(i)]),.004)
    const next=v=>add(shift,rotate(tilt,rotate(q,v)))
    assert.ok(dist(next(leg.hip),leg.hip)<=.02)
    const p=mix(next(leg.ankle),next(leg.knee),proof.fraction)
    assert.ok(-1000*segmentGap(p,p,0,0,box)>=proof.depthMM-1e-7)
  }
  assert.ok(inside(leg,box,50,5).depthMM<=proof.depthMM)
})

test('膝盖实际跟随受力方向，受力记录及原脚掌保持不变',()=>{
  const raw={id:'renamed',source:'test',fps:24,boxId:'moved',frames:[]}
  for(let t=0;t<12;t++){
    const joints={},legs={}
    for(const [side,x] of [['Left',.14],['Right',-.14]]){
      const hip=[x,.78,0],knee=[x,.39,.10],ankle=[x,0,0]
      const active=side==='Left'&&t>=3&&t<=8
      legs[side]={hip,knee,ankle,actualKnee:active?add(knee,[.08,0,0]):knee,actualAnkle:ankle,touch:active,impulse:+active}
      for(const [name,v] of Object.entries({Thigh:hip,Shin:knee,Foot:ankle,Toes:add(ankle,[0,0,.10])}))
        joints[side+name]=v
    }
    raw.frames.push({tick:t,joints,legs,box:{...box,position:[0,.4,-3]},contacts:[]})
  }
  const original=structuredClone(raw)
  const fitted=fitRig(raw,{limit:0,smooth:2,releaseCost:0})
  assert.ok(fitted.frames[5].joints.LeftShin[0]>.14)
  assert.deepEqual(raw,original)
  for(const [i,f] of fitted.frames.entries()){
    const old=raw.frames[i]
    assert.deepEqual(f.legs,old.legs)
    assert.deepEqual(f.box,old.box)
    for(const s of ['Left','Right']){
      const knee=f.joints[s+'Shin'],p=old.legs[s]
      assert.deepEqual(f.joints[s+'Foot'],p.ankle)
      assert.ok(Math.abs(dist(knee,p.hip)-dist(p.knee,p.hip))<1e-9)
      assert.ok(Math.abs(dist(knee,p.ankle)-dist(p.knee,p.ankle))<1e-9)
    }
  }
  for(const f of raw.frames){f.legs.Left.touch=false;f.legs.Left.impulse=0}
  assert.deepEqual(fitRig(raw).frames.map(f=>f.joints),raw.frames.map(f=>f.joints))
  assert.throws(()=>fitRig(raw,{increment:0}),/参数/)
})

test('错误签名先于求解拦截，线段量测覆盖交叉、平行和端点',async()=>{
  let runs=0
  await assert.rejects(sampleRig({},{signature:'bad'},()=>{runs++}),/摘要/)
  assert.equal(runs,0)
  const a=[0,0,0],b=[1,0,0]
  assert.equal(closest(a,b,[.5,0,-1],[.5,0,1]),0)
  assert.equal(closest(a,b,[0,1,0],[1,1,0]),1)
  assert.equal(closest(a,b,[2,0,0],[2,0,0]),1)
})
