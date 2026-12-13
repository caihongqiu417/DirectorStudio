import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createStrike,gestureTime,leadTime,actionDuration,emptyProject,type Cast} from '../sdk/index.js'

function pair(start:number,kind:Parameters<typeof createStrike>[0]){
  const skill=createStrike(kind),actors=emptyProject().actors
  const aim=actors[1].pos
  const cast:Cast={index:1,start,skill,actors,span:actionDuration(skill),passive:false,
    origins:[actors[0].pos],aim,contacts:[{shot:0,target:actors[1].id,pos:aim,time:skill.release,immune:false}]}
  const movement:Cast={index:0,start:0,skill,actors,span:start,passive:false,origins:[],aim,contacts:[],
    behavior:{kind:'dash',duration:start,distance:3,height:0},targets:[actors[0].id]}
  return {movement,cast}
}

test('位移中的预备不提前接触或截断收势，各帧率与接招时间一致',()=>{
  for(const kind of ['basic','rising','heavy','empowered','sweep'] as const)
    for(const fps of [24,30,60,120])for(const start of [.1,.35,.42,.91]){
      const {movement,cast}=pair(start,kind)
      const lead=leadTime(movement,cast)
      assert.ok(lead>0&&lead<start)
      const {release}=cast.skill,end=actionDuration(cast.skill)
      const contact=Math.ceil((start+release)*fps-1e-8)/fps
      const at=(t:number)=>gestureTime(cast,t,fps,lead)
      assert.ok(at(start)>0&&at(contact-1/fps)<release)
      assert.ok(Math.abs(at(contact)-release)<1e-8)
      assert.ok(Math.abs(at(start+end)-end)<1e-8)
      let last=0
      for(let i=0;i<=(start+end)*fps;i++){
        const v=at(i/fps)
        assert.ok(v+1e-8>=last)
        last=v
      }
    }
})
test('落空、免疫不留顿，静止与长等待没有位移预备',()=>{
  const {movement,cast}=pair(.4,'basic')
  const hit=cast.start+cast.skill.release+.033
  const delayed=gestureTime(cast,hit,60)
  const miss=gestureTime({...cast,contacts:[]},hit,60)
  assert.ok(delayed<miss)
  cast.contacts[0].immune=true
  assert.equal(gestureTime(cast,hit,60),miss)
  assert.equal(leadTime(undefined,cast),0)
  assert.equal(leadTime({...movement,targets:[]},cast),0)
  assert.equal(leadTime(movement,{...cast,start:1}),0)
})
