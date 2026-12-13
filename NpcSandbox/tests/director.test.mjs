import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bindReports,choreograph,directing,directTake,driveContacts} from '../sdk/director.mjs'
import {blockingAt} from '../sdk/blocking.mjs'

const take=JSON.parse(readFileSync(new URL('../examples/moonlight.take.json',import.meta.url),'utf8'))
const cast=take.cues[3]
const report={index:3,actor:'a',target:'b',skill:'tide-pulse',releaseFrame:259,contactFrame:274,result:'hit'}
function target(take,frame){
  const {poses,b}=choreograph(take,frame)
  return poses[b].kinetics
}
const near=(a,b)=>assert(Math.abs(a-b)<1e-8,a+' != '+b)

test('第 235 帧开始，第 259 帧释放，第 274 帧才允许受力，倒拖与重开一致',()=>{
  assert.equal(cast.frame,235)
  const staged=structuredClone(take)
  staged.cues[3].director={kind:'cast',result:'block',side:1,strength:.78}
  const bound=bindReports(staged,[report])
  assert.deepEqual(bound.cues[3].director,{kind:'cast',source:'host',release:.8,arrival:1.3,result:'hit',side:1,strength:.78})
  assert.equal(staged.cues[3].director.result,'block')
  for(const f of [235,258,259,273])assert.equal(target(bound,f).kind,'ready')
  assert.equal(target(bound,274).kind,'impact')
  assert.equal(target(bound,274).t,0)
  const reopened=JSON.parse(JSON.stringify(bound))
  for(const f of [280,274,273,259,281,274])assert.deepEqual(choreograph(reopened,f),choreograph(bound,f))
})

test('落空只闪避，格挡先迎接，unknown 清除先前格挡与碰撞反应',()=>{
  const blocked=bindReports(take,[{...report,result:'block'}])
  assert.equal(target(blocked,273).kind,'brace')
  assert.equal(target(blocked,274).kind,'brace')
  const miss=bindReports(blocked,[{...report,result:'miss',contactFrame:null}])
  assert.equal(target(miss,272).kind,'evade')
  const unknown=bindReports(blocked,[{...report,result:'unknown',contactFrame:undefined}])
  const staged=directTake(take)
  for(let frame=cast.frame;frame<cast.frame+cast.frames;frame++){
    assert.equal(target(unknown,frame).kind,'ready')
    assert.equal(target(staged,frame).kind,'ready')
    assert.notEqual(target(miss,frame).kind,'impact')
  }
})

test('首帧允许释放和接触，显式技能时刻可延续至镜头末尾',()=>{
  const first=bindReports(take,[{...report,releaseFrame:235,contactFrame:235}])
  assert.equal(first.cues[3].director.release,0)
  assert.equal(first.cues[3].director.arrival,0)
  assert.equal(target(first,235).kind,'impact')
  const duration=cast.frames/take.fps
  for(const release of [0,duration*.91,duration]){
    const sample={...take,library:[{id:cast.skill,release}]}
    const info=directing(sample,cast)
    assert.equal(info.release,release)
    assert(info.arrival>=release&&info.arrival<=duration)
    assert.equal(directing(sample,{...cast,director:{release:0}}).release,0)
  }
})

test('拒绝错配镜号、演员、招式、重复报告、越界或虚构接触',()=>{
  for(const change of [{index:0},{index:3.2},{actor:'other'},{target:'a'},{skill:'other'},
    {releaseFrame:234},{releaseFrame:283},{releaseFrame:235.5},{contactFrame:258},
    {contactFrame:283},{contactFrame:274.5},{contactFrame:null},{result:'miss'},
    {result:'unknown'},{result:'block',contactFrame:undefined},{result:'not-a-result'}]){
    assert.throws(()=>bindReports(take,[{...report,...change}]),/不匹配|无效|接触/)
  }
  assert.throws(()=>bindReports(take,[report,report]),/不匹配/)
})

test('迎步沿用原站位限制，脚落定后不随身体回滑，普通对白步长不变',()=>{
  const cue=take.cues[1],start=cue.frame,end=start+cue.frames,actor=1
  const normal=f=>blockingAt(take,f)[actor]
  near(normal(start).x-normal(end).x,.60)
  for(const spread of [.54,1,1.16]){
    const at=f=>choreograph(take,f,spread).poses[actor]
    const origin=at(start),land=at(end)
    const expected=Math.min(.88,2*1.04*1.84*spread-1.31)
    near(origin.x-land.x,expected)
    const order=[20,3,9,14,20,33,35,36,49,15,26]
    for(const delta of order){
      const p=at(start+delta)
      for(const [j,foot] of (p.step?.swing??[]).entries()){
        if(foot.phase===0)near(p.x+foot.x,origin.x)
        if(foot.phase===1)near(p.x+foot.x,land.x)
        if(delta>=Math.ceil(driveContacts[j]*take.fps))assert.equal(foot.phase,1)
      }
      assert(p.x>=land.x-1e-8&&p.x<=origin.x+1e-8)
    }
    near(at(start+25).x,land.x)
    assert.equal(at(start+36).kinetics.t,0)
  }
  const close=choreograph(take,start,.37).poses[actor]
  assert.equal(close.step,null)
  assert.equal(close.kinetics.kind,'ready')
})
