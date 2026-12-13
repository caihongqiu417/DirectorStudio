import assert from 'node:assert/strict'
import test from 'node:test'
import {blank,buildNavigation,compile,replayWalk,traceSight,walk,type Compiled,type XZ} from '../sdk/index.js'
import {AssemblyBook,buildAssembly} from '../sdk/assembly/index.js'
import {assemblyView} from '../app/project-layers.js'

function scene(){
  const book=new AssemblyBook(blank('墙和带顶步道',347,'site'))
  const wall=buildAssembly(compile(book.session.world),{points:[[-6,0],[6,0]],keys:['a','b']},{
    kind:'wall',height:3,openings:[{edge:'a',t:.5,width:1.6,height:2.2}]})
  book.session.approve(book.stage(wall,'留门').id)
  const deck=buildAssembly(compile(book.session.world),{points:[[-4,7],[4,7]]},{
    kind:'corridor',width:3,lift:.24,height:2.8,gap:0,roof:true})
  book.session.approve(book.stage(deck,'走廊').id)
  const {world,manifest}=book.save()
  return {world,bytes:new TextEncoder().encode(JSON.stringify(manifest))}
}
function route(site:Compiled,a:XZ,b:XZ,radius=.28,height=1.75){
  const rules={mode:'links',radius,height} as const
  const graph=buildNavigation(site,{worldId:site.world.id,markers:[{id:'a',at:a},{id:'b',at:b}],
    links:[{id:'cross',from:'a',to:'b',twoWay:true}]},rules)
  const trip=graph.route('a','b')
  assert.equal(!!trip,!!graph.route('b','a'))
  if(trip)assert.ok(replayWalk(site,trip,rules).maxError!<.001)
  return trip
}

test('公共试走保留拼装走道的脚下高度和头顶横梁',()=>{
  const {world,bytes}=scene()
  const site=assemblyView(world,bytes)!
  const path=route(site,[-3,7],[3,7])
  assert.ok(path)
  assert.ok(path.points.every(p=>Math.abs(p[1]-.24)<.00001))
  assert.ok(path.minHeadroom!==null&&path.minHeadroom>2&&path.minHeadroom<3)
  assert.ok(path.minWidth!==null&&Math.abs(path.minWidth-2.44)<.01)
  assert.equal(route(site,[-3,7],[3,7],.28,3.2),null)
})
test('拼装墙挡住直线，门洞可过，换体型重新测量',()=>{
  const {world,bytes}=scene()
  const site=assemblyView(world,bytes,.28)!
  assert.ok(route(site,[0,2],[0,-2]))
  assert.ok(!traceSight(site,[0,1,2],[0,1,-2]))
  assert.ok(traceSight(site,[2,1,2],[2,1,-2])?.id)
  assert.ok(traceSight(site,[0,2.6,2],[0,2.6,-2])?.id)
  assert.equal(route(site,[2,2],[2,-2]),null)
  assert.ok(walk(site,[2,0,2],0,-4)[2]>0)
  const wide=assemblyView(world,bytes,.95)!
  assert.notEqual(wide,site)
  assert.equal(route(wide,[0,2],[0,-2],.95),null)
  assert.equal(assemblyView(world,undefined),undefined)
})
