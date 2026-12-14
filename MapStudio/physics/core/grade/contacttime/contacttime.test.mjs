import test from 'node:test'
import assert from 'node:assert/strict'
import {signature,reviewTime,createTimeReview} from './index.mjs'
import {paceCurve} from './pace.mjs'

function sample(shift=0){
  const centers=Array.from({length:40},(_,i)=>[Math.min(1,Math.max(0,(i-10+shift)/10)),0,0])
  const ticks=Array.from({length:12},(_,i)=>i+9)
  const contacts=ticks.map(tick=>({tick,impulse:2,side:'Right',part:'Shin'}))
  return {centers,contacts,stats:{ticks,vector:[1000,0],travel:1000,
    shin:0,sole:0,pad:0,shaft:0,knee:1,ankle:1,heelError:1,stanceError:1,support:0,footBelow:0,
    heelDrift:0,toeDrift:0,gate:0,cloth:0,wet:0,boxWet:0,wave:0,boxLowest:0,contacts:[]}}
}
const opts={fps:24}
test('同帧、同方向、同接触且腿脚安全可以通过',()=>{
  const report=reviewTime(sample(),sample(),opts)
  assert.ok(report.accepted)
  assert.equal(report.change.peak,0)
  assert.equal(report.recall,1)
})
test('同一终点、同样冲量的提前滑开仍然拒绝',()=>{
  const result=reviewTime(sample(),sample(5),opts)
  assert.equal(result.change.endpoint,0)
  assert.equal(result.impulseBefore,result.impulseAfter)
  assert.equal(result.levels[1].delta,-5)
  assert.ok(result.change.peak>=500)
  assert.equal(result.accepted,false)
})
test('只保留起止帧或更换参与腿无法伪造连续接触',()=>{
  const holes=sample()
  holes.contacts=holes.contacts.filter((_,i)=>i===0||i===11)
  holes.stats.ticks=holes.contacts.map(c=>c.tick)
  assert.equal(reviewTime(sample(),holes,opts).pathAccepted,false)
  const switched=sample()
  switched.contacts.forEach(c=>c.side='Left')
  assert.equal(reviewTime(sample(),switched,opts).pathAccepted,false)
})
test('轨迹再现不会替腿脚或水域错误放行',()=>{
  const unsafe=sample()
  unsafe.stats.ankle=90
  unsafe.stats.boxWet=9
  const result=reviewTime(sample(),unsafe,opts)
  assert.ok(result.pathAccepted)
  assert.ok(!result.poseAccepted&&!result.sceneAccepted&&!result.accepted)
})
test('失配、坏数和过期源先行报错',async()=>{
  const b=sample()
  b.centers[8][0]=NaN
  assert.throws(()=>reviewTime(sample(),b,opts),/位置/)
  let opened=false
  await assert.rejects(createTimeReview({name:'新版'},{signature:await signature({name:'旧版'})},()=>opened=true),/签名/)
  assert.equal(opened,false)
})
test('节奏试算不倒放、不停帧，保留首尾和原帧率',()=>{
  const curve=paceCurve(120,60,8,24)
  assert.equal(curve[0],0)
  assert.equal(curve.at(-1),119)
  assert.equal(curve[60],52)
  for(let i=1;i<curve.length;i++)assert.ok(curve[i]>curve[i-1])
  assert.throws(()=>paceCurve(100,50,10,12),/步速/)
})
