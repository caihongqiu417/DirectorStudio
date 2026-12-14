import test from 'node:test'
import assert from 'node:assert/strict'
import {recouple,propose,signature,inspect} from './index.mjs'
import {respond} from './react.mjs'

const id='演员乙',boxId='道具二'
const example={frames:[{actors:[{id,joints:{
  Pelvis:[0,1,0],LeftThigh:[.08,.8,0],LeftShin:[.09,.42,.11],LeftFoot:[.1,.04,0]
}}]}]}
const request={id,boxId,signature:'known',axis:[1,0,0]}
const observed=x=>({raw:{id,boxId,source:'known'},measured:{
  stats:{side:'Left'},contacts:[{tick:0,side:'Left',part:'Shin'}],centers:[[x,.2,0]]}})

test('换名、反向坐标轴及道具换侧依然从实测触箱侧开始',()=>{
  const first=propose(example,request,observed(.5))
  const reverse=propose(example,{...request,axis:[-1,0,0]},observed(.5))
  assert.equal(first.side,'Left')
  assert.equal(first.towards[0],reverse.towards[0])
  const moved=propose(example,request,observed(-.5))
  assert.equal(first.sign,-moved.sign)
  assert.equal(first.towards[0],-moved.towards[0])
  assert.throws(()=>propose(example,{...request,id:'其他演员'},observed(1)),/不一致/)
})

test('脚踝反馈限定在摆动期，膝点可动，最大纠偏和水平分量受限',()=>{
  const leg={knee:[0,.4,0],ankle:[0,0,0],actualKnee:[.1,.4,0],actualAnkle:[.08,-.1,0],
    impulse:1,touch:true}
  const r={frames:[false,true].map(support=>({legs:{Right:{...leg,support}},box:{position:[-.3,.1,0]}}))}
  const before=structuredClone(r)
  const next=respond(r,{side:'Right'},{limitMM:15})
  assert.deepEqual(next[0].foot,[.015,0,0])
  assert.deepEqual(next[1].foot,[0,0,0])
  assert.ok(Math.abs(next[1].knee[0]-.015)<1e-9)
  assert.deepEqual(r,before)
  assert.throws(()=>respond(r,{side:'Right'},{limitMM:-1}),/无效/)
})

test('未触箱和未受力时不引入反馈，过期工程不进入物理求解',async()=>{
  const frames=[{legs:{Left:{knee:[0,.4,0],ankle:[0,0,0],impulse:0,touch:false}}}]
  assert.deepEqual(respond({frames},{side:'Left'}),[{knee:[0,0,0],foot:[0,0,0]}])
  let count=0
  await assert.rejects(recouple(example,request,()=>count++),/摘要/)
  assert.equal(count,0)
})

test('针对此工程的完整复核才能返回诊断，区分支撑、分离和跨脚问题',async()=>{
  const project={systems:{rigid:{hz:192}}},source=await signature(project)
  const raw={id,boxId,source,frames:[{},{}],fps:24}
  const foot={minGap:{mm:.1},maxSupportGap:{mm:.4},maxDrift:{mm:.2}}
  const audit={source,id,boxId,fps:24,hz:192,proof:await signature(raw),sampled:{samples:9,inside:0},
    impulses:{proxySteps:1,separatedSteps:0,directSeparatedSteps:0},crossings:{},soles:{Left:foot,Right:foot}}
  const v={project,raw}
  assert.deepEqual((await inspect(v,audit)).issues,[])
  const detail={source,proof:audit.proof,samples:9,byJoint:{LeftFoot:{separated:[[.125,.125]]}}}
  assert.equal((await inspect(v,audit,detail)).directSeparatedSteps,1)
  await assert.rejects(inspect(v,{...audit,quick:true}),/全部子步/)
  await assert.rejects(inspect(v,{...audit,proof:'changed'}),/不一致/)
  audit.crossings['LeftFoot-RightShin']=[0]
  audit.impulses.separatedSteps=1
  audit.soles.Right={...foot,minGap:{mm:-.01}}
  assert.equal((await inspect(v,audit)).issues.length,3)
})
