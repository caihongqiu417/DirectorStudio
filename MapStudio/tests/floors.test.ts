import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,buildNavigation,compile,interpret,readWorld,replayWalk,Session,walk,
  type NewNode,type XZ} from '../sdk/index.js'

const slab=(id:string,height:number,y=0,width=4,depth=4):NewNode=>({id,name:id,snap:'absolute',
  position:[0,y,0],body:{kind:'shape',shape:'box',width,depth,height,walkable:true}})
function site(...nodes:NewNode[]){return compile(readWorld({...blank(),nodes}))}
function route(scene:ReturnType<typeof site>,step=.48,a:XZ=[0,5],b:XZ=[0,-5]){
  return buildNavigation(scene,{worldId:scene.world.id,markers:[{id:'a',at:a},{id:'b',at:b}],
    links:[{id:'through',from:'a',to:'b',twoWay:true}]},{mode:'links',step})
}
test('同一地板的步高、实走与连接查询一致，反向也能上台阶',()=>{
  const s=site(slab('landing',.36))
  assert.equal(s.ground.height([0,0]),0)
  assert.equal(s.ground.floor([0,0],0),.36)
  assert.equal(s.ground.floor([2,2],0),.36)
  assert.equal(s.ground.floor([2.01,2],0),0)
  for(const [a,b] of [['a','b'],['b','a']]){
    assert.equal(route(s,.2).route(a,b),null)
    const trip=route(s,.36).route(a,b)!
    assert.ok(trip)
    assert.ok(trip.points.some(p=>p[1]===.36))
    assert.ok(replayWalk(s,trip,{step:.36}).maxError!<1e-6)
  }
  assert.ok(walk(s,[0,0,4],0,-6,.28,.2)[2]>2)
  assert.equal(walk(s,[0,0,4],0,-4)[1],.36)
})
test('旋转缩放按实际朝向，隐藏后失效，旧形状仍作障碍',()=>{
  const n:NewNode={...slab('base',.16),rotation:[0,90,0],scale:[.5,2,1.5]}
  const s=site(n)
  assert.equal(s.ground.floor([2.8,0]),.32)
  assert.equal(s.ground.floor([0,1.2]),0)
  assert.equal(site({...n,visible:false}).ground.floor([0,0]),0)
  const old=site({...n,body:{kind:'shape',shape:'box',height:.16}})
  assert.equal(old.ground.floor([0,0]),0)
  assert.equal(route(old).route('a','b'),null)
  assert.throws(()=>site({...n,rotation:[15,0,0]}),/平放/)
  assert.throws(()=>site({...n,body:{kind:'shape',shape:'sphere',walkable:true}}),/方体/)
})
test('上层和下层分开判定，头顶用板底，站上去用板顶',()=>{
  for(const order of [false,true]){
    const list=[slab('up',.3,2.2),slab('step',.3)]
    const s=site(...(order?list.reverse():list))
    assert.equal(s.ground.walkSpace([0,0],0).ceiling,2.2)
    assert.equal(s.ground.floor([0,0],0),.3)
    assert.equal(s.ground.floor([0,0],2.5),2.5)
    assert.ok(route(s).route('a','b'))
    assert.ok(walk(s,[0,0,4],0,-8)[2]<-3.9)
  }
  const low=site(slab('up',.4,1.8),slab('step',.3))
  assert.equal(route(low).route('a','b'),null)
  assert.ok(walk(low,[0,0,4],0,-8)[2]>1.9)
})
test('手工和规划动作保留同一结构，可撤消并从已确认版本复测',()=>{
  const s=new Session(blank()),base=s.world
  const ops=interpret(compile(base),{summary:'加一层能踩的地板',actions:[
    {action:'shape',name:'地板',shape:'box',width:4,depth:5,height:.4,at:[50,50],surface:'board',walkable:true}
  ]},{selection:{ids:[]}})
  const draft=s.propose(ops)
  assert.equal(s.world,base)
  assert.equal(compile(draft.world).ground.floor([0,0],0),.4)
  s.approve(draft.id)
  const opened=readWorld(JSON.parse(JSON.stringify(s.world)))
  assert.equal(compile(opened).ground.floor([0,0],0),.4)
  s.approve(s.undo().id)
  assert.equal(s.world,base)
})
