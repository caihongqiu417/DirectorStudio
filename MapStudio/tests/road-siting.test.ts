import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { blank, type Node, type NewNode, type XZ, type World } from '../sdk/model.js'
import { compile } from '../sdk/compiler.js'
import { dist, rect, worldXZ } from '../sdk/geometry.js'
import { buildNavigation, replayWalk } from '../sdk/navigation.js'
import { readWorld } from '../sdk/session.js'
import { siteLandRoads } from '../sdk/road-siting.js'

const ids=(...values:string[])=>new Set(values)
const road=(id:string,points:XZ[],width=3):NewNode=>({id,name:id,body:{kind:'path',points,width,use:'road'}})
const pool=(center:XZ,w:number,d:number):NewNode=>({id:'pond',name:'水面',body:{
  kind:'patch',mode:'water',amount:0,fade:0,area:rect(center,w,d)}})
const channel=(points:XZ[],width:number):NewNode=>({id:'stream',name:'河道',body:{kind:'path',use:'river',points,width}})
function stage(nodes:NewNode[],land:Partial<World['terrain']>={},seed=527){
  const base=blank('测试',seed)
  return readWorld({...base,terrain:{...base.terrain,...land},nodes})
}
function apply(world:World,results:Map<string,XZ[]>){
  return readWorld({...world,nodes:world.nodes.map(n=>results.has(n.id)?
    {...n,body:{...n.body,points:results.get(n.id)}}:n)})
}
function xy(n:Node){
  if(n.body.kind!=='path')throw Error('Need a path')
  return n.body.points.map(p=>worldXZ(n,p))
}
function verify(world:World,id:string){
  const site=compile(world),g=site.ground,r=g.roads.get(id)!
  const graph=buildNavigation(site,{worldId:world.id,markers:[{id:'a',path:id,t:0},{id:'b',path:id,t:1}]},{mode:'paths'})
  for(const [a,b] of [['a','b'],['b','a']]){
    const route=graph.route(a,b)
    assert.ok(route,JSON.stringify(graph.rejections.slice(0,2)))
    assert.ok(replayWalk(site,route).maxError!<.28)
  }
  // Independent stations and lateral offsets, including the shoulders.
  const steps=Math.ceil(r.curve.length/.13)
  for(let i=0;i<=steps;i++)for(const f of [0,-1,1,-.6,.6]){
    const p=r.curve.at(i/steps,f*r.width/2).point
    const level=g.waterAt(p)
    assert.ok(level===null||g.height(p)>=level-.001,'Wet sample '+p)
  }
}
function coast(turn=0,span=120,reverse=false){
  const p:XZ[]=[[-.37*span,-.37*span],[-.37*span,.37*span],[.37*span,.37*span]]
  const n=road('new',reverse?p.reverse():p,span/12)
  return stage([{...n,rotation:[0,-turn,0]}],{form:'shore',water:0,span,relief:span/10,bearing:turn},347)
}
test('the complete centreline and width stay on shore across scales, yaw and reversal',()=>{
  for(const [yaw,span,reverse] of [[0,120,false],[90,60,true],[180,240,true],[37,120,false]] as const){
    const original=coast(yaw,span,reverse)
    const text=JSON.stringify(original)
    const fit=siteLandRoads(original,ids('new'))
    assert.equal(JSON.stringify(original),text)
    assert.match(fit.notes[0],/平移.*米.*缩短.*%.*路宽不变/)
    const next=apply(original,fit.points)
    const [a,b,c]=xy(original.nodes[0]),[u,v,w]=xy(next.nodes[0])
    const s=dist(u,v)/dist(a,b)
    assert.ok(s>=.6-1e-8&&s<=1)
    assert.ok(Math.abs(s-dist(v,w)/dist(b,c))<1e-8)
    for(const k of [0,1])assert.ok(Math.abs((v[k]-u[k])-s*(b[k]-a[k]))<1e-7)
    verify(next,'new')
    assert.equal(siteLandRoads(next,ids('new')).points.size,0)
  }
})
test('manual, referenced and existing roads, bridges, locked or lifted paths are untouched',()=>{
  const original=coast(),a=original.nodes[0]
  assert.equal(siteLandRoads(original,ids()).points.size,0)
  const nodes:NewNode[]=[a,{...a,id:'ink'},{...a,id:'reference'},
    {...a,id:'fixed',locked:true},{...a,id:'above',snap:'absolute'},
    {...a,id:'offset',position:[0,1,0]},
    {...a,id:'bridge',body:{kind:'path',use:'bridge',width:4,points:xy(a)}}]
  const world=readWorld({...original,nodes})
  const fit=siteLandRoads(world,ids('fixed','bridge','offset','above'))
  assert.deepEqual(fit.notes,[])
  assert.equal(fit.points.size,0)
  assert.equal(siteLandRoads(stage([road('plain',[[-20,0],[20,0]])]),ids('plain')).points.size,0)
})
test('keep an unchanged dry plan on a map with water, including fixed ends',()=>{
  const w=stage([road('dry',[[-20,0],[20,0]]),pool([0,8],4,1)])
  const before=JSON.stringify(w)
  const fit=siteLandRoads(w,ids('dry'),ids('dry'))
  assert.equal(fit.points.size,0)
  assert.equal(JSON.stringify(w),before)
})
test('a tiny interior pool between stations is detected even when both shoulders and centre are clear',()=>{
  const w=stage([road('r',[[-12,0],[12,0]],4),pool([.123,1.42],.011,.013)])
  assert.throws(()=>siteLandRoads(w,ids('r'),ids('r')),/固定.*重画.*桥/)
  const fit=siteLandRoads(w,ids('r'),ids(),0)
  const points=fit.points.get('r')!
  assert.ok(points[0][1]<-.55&&points[0][1]>-.8)
  assert.equal(dist(points[0],points[1]),24)
  verify(apply(w,fit.points),'r')
})
test('crossing a narrow pre-existing river is caught geometrically, including rotated nodes',()=>{
  const r={...road('r',[[-6,0],[6,0]],1.5),position:[3,0,0] as [number,number,number],
    rotation:[0,90,0] as [number,number,number],scale:[1.5,1,2] as [number,number,number]}
  const original=stage([r,channel([[-1,.253],[5,.253]],.03)])
  const fit=siteLandRoads(original,ids('r'))
  assert.equal(fit.points.size,1)
  const next=apply(original,fit.points)
  assert.deepEqual(next.nodes[1],original.nodes[1])
  assert.ok(xy(next.nodes[0])[0][0]>6)
  verify(next,'r')
})
test('a single translation preserves parallel spacing, even for opposite draw directions',()=>{
  const a=road('a',[[-12,-3],[12,-3]],2),b=road('b',[[12,3],[-12,3]],2)
  const original=stage([a,b,pool([0,-3],3,2)])
  const result=siteLandRoads(original,ids('a','b'))
  const [p,q]=['a','b'].map(id=>result.points.get(id)!)
  assert.equal(dist(p[0],p[1]),24)
  assert.equal(q[1][1]-p[0][1],6)
  assert.throws(()=>siteLandRoads(stage([a,b],{water:1}),ids('a','b')),/并排间距.*桥/)
})
test('shared endpoints remain identical and a fixed entrance pins its connected group',()=>{
  const w=stage([road('one',[[-8,0],[0,0]]),road('two',[[0,0],[6,5]]),pool([-5,0],1,1)])
  assert.throws(()=>siteLandRoads(w,ids('one','two'),ids('two')),/端点已固定/)
  const fit=siteLandRoads(w,ids('one','two'))
  assert.deepEqual(fit.points.get('one')?.at(-1),fit.points.get('two')?.[0])
})
test('give actionable feedback when no reachable shoreline is available or shrinking is disabled',()=>{
  assert.throws(()=>siteLandRoads(coast(),ids('new'),ids(),0),/最多缩短 0%.*重画.*桥/)
  const w=stage([road('r',[[-8,0],[8,0]])],{water:1})
  assert.throws(()=>siteLandRoads(w,ids('r')),/遇水.*陆地重画.*桥/)
  assert.throws(()=>siteLandRoads(w,ids('r'),ids(),.41),/缩短比例/)
})
if(process.env.ROAD_CAPTURE)test('independent replay of a captured proposal before pending placements',async()=>{
  const data=unzipSync(await readFile(process.env.ROAD_CAPTURE!))
  const raw=readWorld(JSON.parse(strFromU8(data['world.json'])))
  const n=raw.nodes.find(n=>n.body.kind==='path'&&n.body.use==='road')!
  const w=readWorld({...raw,nodes:raw.nodes.filter(o=>o.body.kind!=='building')})
  const t0=performance.now(),fit=siteLandRoads(w,ids(n.id)),elapsed=performance.now()-t0
  const next=apply(w,fit.points)
  verify(next,n.id)
  console.log(JSON.stringify({elapsed,notes:fit.notes,points:fit.points.get(n.id)}))
})
