import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {unzipSync,strFromU8} from 'fflate'
import {blank,dist,edgeDistance,makeId,nodeSchema,rotate,type Node,type XZ} from '../../sdk/index.js'
import {add,worldPoints,type Recipe} from '../../sdk/assembly-query.js'
import {fit} from './ink.js'
import {checkDoors,cut,Desk,extend,resize,suggest,testDoor} from './blocks.js'

const noisy=(pts:XZ[],closed=true,amp=.047)=>{
  const next=closed?[...pts,pts[0]]:pts
  return [...next.slice(0,-1).flatMap(([x,z],k)=>Array.from({length:20},(_,i):XZ=>[
    x+(next[k+1][0]-x)*i/20+amp*Math.sin(i*9+k),z+(next[k+1][1]-z)*i/20+amp*Math.cos(i*3+k)])),next.at(-1)!]
}
const inputs:XZ[][]=[
  [[-6,3],[4,3],[5,-1],[1,-4],[-4,-3]],
  [[-6,-4],[5,-4],[5,0],[-1,0],[-1,4],[-6,4]],
  [[-5,2],[1,5],[5,2],[5,-2],[2,-4],[-3,-4]],
]
const runs=[]
for(const [i,base] of inputs.entries())for(const [mirror,k,yaw,x,z] of [[1,1,0,0,0],[-1,1,0,19,-12],[-1,.6,34,5,11],[1,1.75,-51,-18,0]]){
  const p=(v:XZ)=>add([x,z],rotate([v[0]*mirror*k,v[1]*k],yaw))
  const truth=base.map(p)
  const desk=new Desk(blank()),strokes=[noisy(base).map(p)]
  if(yaw>0)strokes[0].reverse()
  const {options,contour,issues}=suggest(desk.original.site,strokes,.03*k)
  const delta=Math.max(...truth.map(t=>edgeDistance(t,contour.points)))
  assert.equal(contour.points.length,truth.length)
  assert(delta<.18*k)
  assert(!options.some(o=>o.title==='拉齐成房'))
  assert(options.length>=2)
  const o=options.find(o=>o.title==='围墙留门')!
  assert(o,JSON.stringify({i,mirror,k,contour,issues}))
  const first=desk.stage(o)
  const {door,test}=checkDoors(desk.preview,o.id)[0]
  assert(test.pass)
  assert(!testDoor(desk.preview.site,door,2.6).pass)
  const {id}=desk.stage(options[1])
  assert.throws(()=>desk.session.approve(first.id))
  desk.session.discard(id)
  assert.equal(desk.session.world.nodes.length,0)
  desk.session.approve(desk.stage(o).id)
  assert.equal(desk.book.save().manifest.recipes.length,1)
  const undo=desk.session.undo()
  assert(!desk.preview.site.world.nodes.length)
  desk.session.approve(undo.id)
  desk.session.approve(desk.session.redo().id)
  assert.equal(desk.book.recipes[0].id,o.id)
  runs.push({i,mirror,k,yaw,x,z,delta,options:options.map(o=>o.title),errors:test.errors,samples:test.samples})
}
console.log(JSON.stringify(runs,null,2))
const lines:XZ[][]=[[[-5.1,3],[4.8,3]],[[5,-3],[-4.75,-3]],[[-5,2.9],[-5,-2.8]],[[5,-2.9],[5,2.86]]]
const desk=new Desk(blank())
const {options,contour}=suggest(desk.original.site,lines)
assert.equal(contour.joins.length,3)
assert(contour.closed)
assert.equal(contour.points.length,4)
assert.equal(options.length,3)
const house=options.find(o=>o.title==='拉齐成房')!
desk.stage(house)
assert.equal(checkDoors(desk.preview,house.id).length,2)
const wall=options.find(o=>o.title==='连续围墙')!
desk.stage(wall)
const current=():Recipe=>desk.preview.manifest.recipes[0]
desk.stage(cut(desk.preview.site,current(),[-2,3],[0,3]))
desk.stage(resize(desk.preview.site,current(),4.4))
assert.equal(desk.session.world.nodes.length,0)
desk.session.approve(desk.session.preview!.id)
const before=desk.book.save()
const fresh=new Desk(before.world,before.manifest)
const change=extend(fresh.original.site,fresh.book.recipes[0],[[5,-3],[3,-6],[-3,-6],[-5,-3]])
fresh.session.approve(fresh.stage(change).id)
assert.equal(fresh.book.recipes[0].sketch.points.length,6)
assert.deepEqual(checkDoors(fresh.original,wall.id)[0].door,checkDoors(desk.original,wall.id)[0].door)
assert.throws(()=>cut(desk.original.site,current(),[1,3],[1.3,3]))
assert.throws(()=>fit([[[-4,-3],[4,3],[-4,3],[4,-3],[-4,-3]]]))
assert.throws(()=>fit([[[-4,-1],[-2,3]],[[5,2],[2,-3]]]))
const ambiguous=suggest(new Desk(blank()).original.site,[[[-4,4],[4,4],[4,-4],[-4,-4],[-4,2.6]]])
console.log(ambiguous.contour,ambiguous.issues,ambiguous.options.map(x=>x.title))
assert(ambiguous.contour.maybe&&ambiguous.options.some(o=>o.closed)&&ambiguous.options.some(o=>!o.closed))
const bent=new Desk(blank())
const open=suggest(bent.original.site,[[[-4,1],[0,3],[6,2]]]).options
assert.equal(open.length,2)
bent.session.approve(bent.stage(open[0]).id)
const begin=worldPoints(bent.book.recipes[0])
bent.session.approve(bent.stage(extend(bent.original.site,bent.book.recipes[0],[[6,2],[7,-3],[2,-6]])).id)
assert(dist(worldPoints(bent.book.recipes[0])[0],begin[0])<1e-6)
const locked=structuredClone(before.world)
locked.nodes.forEach(n=>n.locked=true)
const lock=new Desk(locked,before.manifest)
assert.throws(()=>lock.stage(resize(lock.original.site,lock.book.recipes[0],5)))
const blocked=blank()
blocked.nodes.push(nodeSchema.parse({id:makeId('stop'),name:'挡板',position:[-1,0,3],body:{kind:'shape'}}))
const gate=new Desk(blocked)
gate.stage(wall)
assert.throws(()=>cut(gate.preview.site,gate.preview.manifest.recipes[0],[-2,3],[0,3]))
for(const file of process.argv.slice(2)){
  const zip=unzipSync(readFileSync(file)),doc=JSON.parse(strFromU8(zip['world.json']))
  const d=new Desk(doc,zip['assemblies.json']&&JSON.parse(strFromU8(zip['assemblies.json'])))
  console.log(file,doc.nodes.length,doc.terrain,doc.nodes.slice(0,5).map((n:Node)=>[n.name,n.position]),d.book.recipes.length)
}
console.log('OK · 断笔、歧义、自交、阻挡、锁定、续画、撤销重做、配方重开')
