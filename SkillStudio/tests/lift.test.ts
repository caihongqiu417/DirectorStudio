import {test} from 'node:test'
import assert from 'node:assert/strict'
import {actorAt,createSkill,pt,sampleLift,sampleMovement,type Cast,type Movement} from '../sdk/index.js'

const move:Movement={kind:'launch',height:1.35,distance:.6,duration:.68}
function lift(start:number,targets=[2],behavior=move):Cast{
  return {skill:createSkill(),index:0,start,span:behavior.duration,targets,behavior,passive:true,contacts:[],
    aim:pt(2,0),origins:[],actors:[actorAt(1,'astral',0,0,0),actorAt(2,'ranger',1,1.6,0)]}
}
const near=(a:number,b:number)=>assert(Math.abs(a-b)<1e-8,a+' vs '+b)
test('首帧踩地、保持原落地时间和逻辑轨迹，倒拖从绝对秒数重建',()=>{
  for(const fps of [24,30,60]){
    const c=lift(1.31),first=Math.ceil(c.start*fps)/fps,end=c.start+move.duration
    const position=(time:number)=>sampleMovement(move,c.actors,c.aim,c.start,time,c.targets)[0].pos
    const actual=position(first)
    assert.ok(actual.y>0)
    for(const t of [first,(first+end)/2,end,first]){
      const display=sampleLift([c],2,t,fps)
      const ground=position(t)
      const progress=(t-first)/(end-first)
      near(ground.y+display.offsetY,4*move.height*progress*(1-progress))
      near(display.pose!.time,move.duration*progress)
    }
    assert.deepEqual(position(first),actual)
    assert.deepEqual(sampleLift([c],2,first-1/fps,fps),{offsetY:0,pose:undefined})
    assert.equal(sampleLift([c],1,first,fps).pose,undefined)
    assert.equal(sampleLift([c],2,end+.25,fps).pose,undefined)
  }
})
test('同帧多层击飞分别取样，已对齐、短于一帧和未选中时不拉长',()=>{
  const a=lift(.21),b=lift(.215),t=7/30
  near(sampleLift([a,b],2,t,30).offsetY,sampleLift([a],2,t,30).offsetY+sampleLift([b],2,t,30).offsetY)
  for(const q of [lift(.2),lift(.21,[]),lift(.21,[2],{...move,duration:.01}),lift(.21,[2],{...move,kind:'push'})])
    near(sampleLift([q],2,t,30).offsetY,0)
})
