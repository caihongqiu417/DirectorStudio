import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chainTime,nearestOpponent,strikePoseTime} from '../sdk/combat.js'
import {actionDuration,actorAt,createSkill,pt} from '../sdk/document.js'
import {buildSequence,checkCast} from '../sdk/kit.js'
import {createStrike} from '../sdk/fighter.js'
import {createRuntime} from '../sdk/runtime.js'

const engine=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
const caster=actorAt(1,'astral',0,0,0)
const near=actorAt(2,'ranger',1,1.58,0)
const aim=pt(5,0)
const origin={x:0,y:1,z:0}
const strike=createStrike('basic')
test('单体普攻只接触扇区内最近对手，稳定编号打破同距，横扫可同时触及多人',()=>{
  const tie={...near,id:4},behind=actorAt(5,'ranger',1,-.5,0)
  const other=actorAt(6,'ember',1,1,.8)
  const actors=[caster,tie,behind,near,other]
  const seen=(s:typeof strike,list=actors)=>engine.sample(s,list,1,origin,aim).contacts.map(c=>c.target)
  assert.equal(nearestOpponent(actors,aim)?.id,6)
  assert.deepEqual(seen(strike),[6])
  assert.deepEqual(seen(strike,actors.slice(0,4)),[2])
  assert.deepEqual(seen(createStrike('sweep')),[2,4,6])
  assert.deepEqual(seen(strike,[caster,behind]),[-1])
  assert.deepEqual(seen(strike,[caster,{...other,team:0}]),[-1])
  assert.deepEqual(seen(strike,[caster,{...near,pos:pt(2.06,0)}]),[-1])
})
test('主动接招不提前截掉末发，单独播放仍保留整个收势，沉默只允许普通攻击',()=>{
  const cast=createSkill()
  assert.ok(chainTime(cast,strike)>=cast.release+(cast.count-1)*cast.interval)
  assert.equal(chainTime({...cast,action:'leap'},strike),actionDuration({...cast,action:'leap'}))
  assert.equal(chainTime(strike),.49)
  const solo=buildSequence(engine,[strike],strike.id,[caster,near],()=>({origins:[origin],aim}))
  assert.ok(solo.span>=actionDuration(strike))
  assert.equal(checkCast(strike,1,.48,solo.casts,[]),'occupied')
  assert.equal(checkCast(strike,1,.49,solo.casts,[]),undefined)
  const states=[{target:1,effect:'silence' as const,start:0,end:1,active:true,stacks:1}]
  assert.equal(checkCast(strike,1,.5,solo.casts,states),undefined)
  assert.equal(checkCast(createStrike('heavy'),1,.5,solo.casts,states),'silenced')
  assert.equal(checkCast(strike,1,.5,solo.casts,[{...states[0],effect:'freeze'}]),'frozen')
})
test('不同起势时间与作品帧率均在首次接触画格采到动作的发力帧',()=>{
  for(const fps of [24,30,60])for(const start of [0,.4,.49,.89,1.99]){
    for(const kind of ['basic','heavy','rising','sweep','empowered'] as const){
      const s=createStrike(kind)
      const frame=Math.ceil((s.release+start)*fps-1e-8)
      const sample=(i:number)=>strikePoseTime(s,start,i/fps-start,fps)
      assert.ok(Math.abs(sample(frame)-s.release)<1e-7)
      assert.ok(sample(frame-1)<sample(frame)&&sample(frame)<sample(frame+1))
      assert.equal(strikePoseTime(s,start,actionDuration(s),fps),actionDuration(s))
    }
  }
})
