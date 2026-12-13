import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, compile, rect, Session, type Op } from '../../sdk/index.js'
import { Blocked, constraintsSchema } from '../../sdk/landform/types.js'
import { checkRibbon } from '../../sdk/landform/ribbon-check.js'
import { proposeTerrainRoutes } from '../../sdk/landform/index.js'

function inspect(ops:Op[],use:'bridge'|'road'='road',reverse=false){
  const session=new Session(blank())
  const proposal=session.propose([...ops,{op:'insert',node:{id:'path',name:'待查',body:{
    kind:'path',use,width:4,border:false,points:reverse?[[14,0],[-14,0]]:[[-14,0],[14,0]]
  }}}])
  try{
    const site=compile(proposal.world),road=site.ground.roads.get('path')!
    checkRibbon(site,road,constraintsSchema.parse({}))
  }finally{session.discard(proposal.id)}
}
const at=(reason:string,id?:string)=>(e:unknown)=>e instanceof Blocked&&e.reason===reason&&
  e.blocker===id&&!!e.at&&e.at.every(Number.isFinite)

test('路心干燥时仍检查路边水洼和小于取样间隔的笔刷，桥面允许跨过',()=>{
  const water:Op={op:'terrain',values:{water:-.1}}
  const bed=(z:number,d:number):Op=>({op:'insert',node:{id:'bed',name:'洼地',body:{
    kind:'patch',mode:'raise',amount:-1,area:rect([.07,z],8,d),fade:0
  }}})
  for(const reverse of [true,false]){
    assert.throws(()=>inspect([water,bed(1.1,.8)],'road',reverse),at('water'))
    assert.throws(()=>inspect([water,bed(1.163,.008)],'road',reverse),at('water'))
    inspect([water,bed(2.05,.008)],'road',reverse)
  }
  inspect([water,bed(1.1,.8)],'bridge')
  assert.throws(()=>inspect([{op:'terrain',values:{water:.03}}]),at('water'))
})

test('路面和桥面保留路心外锁定箱体及窄墙，允许从有净高的物件下方通过',()=>{
  const post=(y:number):Op=>({op:'insert',node:{id:'post',name:'立柱',locked:true,
    position:[.07,y,1],rotation:[0,30,0],body:{kind:'shape',width:.02,depth:.02,height:2}}})
  const wall:Op={op:'insert',node:{id:'wall',name:'围墙',locked:true,body:{
    kind:'path',use:'wall',points:[[-20,1],[20,1]],width:.3
  }}}
  for(const use of ['bridge','road'] as const){
    for(const reverse of [false,true]){
      assert.throws(()=>inspect([post(0)],use,reverse),at('fixed','post'))
      assert.throws(()=>inspect([wall],use,reverse),at('fixed','wall'))
      inspect([post(4)],use,reverse)
    }
  }
})

test('二次改线不能借用路面偏移垫过水面，另选桥仍须单独确认',()=>{
  const session=new Session(blank())
  const init=session.propose([
    {op:'terrain',values:{water:-.1}},
    {op:'insert',node:{id:'old',name:'旧路',body:{kind:'path',points:[[-14,-8],[14,-8]],width:4}}},
    {op:'insert',node:{id:'bed',name:'洼地',body:{
      kind:'patch',mode:'raise',area:rect([0,1.1],8,.8),amount:-1,fade:0
    }}}
  ])
  const before=session.approve(init.id)
  const plan=proposeTerrainRoutes(compile(before),{stroke:[[-14,0],[14,0]],replaceId:'old',
    width:4,selection:rect([0,0],48)},{maxDeviationM:0,allowBridge:false})
  assert.equal(plan.candidates.length,0)
  assert.ok(plan.issues.some(i=>i.reason==='water'&&i.at&&i.at[2]>.69))
  const alternative=plan.adjustments.find(a=>a.constraints.allowBridge)
  assert.ok(alternative)
  const review=session.propose(alternative.preview.ops)
  assert.deepEqual(review.diff.modified,['old'])
  session.discard(review.id)
  assert.equal(session.world,before)
})
