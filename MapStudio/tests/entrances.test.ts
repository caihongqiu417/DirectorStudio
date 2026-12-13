import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Session,compile,blank,interpret,readWorld,walk,doorPoint,worldXZ,dist,entrySlabs,removeNodes,releaseDoor,
  nodeSchema,type Action,type Node,type World,type XZ} from '../sdk/index.js'

const house:Action={action:'build',name:'厅',at:'中心',width:10,depth:10,entry:'through',floors:1,roof:'hip',frame:'arch',wall:'stone'}
const road:Action={action:'approach',from:'南',building:'厅',name:'门前路',width:2,surface:'paving'}
const draft=(actions:Action[]=[house,road],span=40)=>{
  const s=new Session({...blank(),terrain:{span,form:'plane'}})
  const ops=interpret(compile(s.world),{summary:'生成',actions},{selection:{ids:[]},siteRoads:true})
  const p=s.propose(ops)
  assert.equal(s.world.nodes.length,0)
  s.approve(p.id)
  return s
}
function endpoints(world:World){
  const b=world.nodes.find(n=>n.body.kind==='building')!
  const r=world.nodes.find(n=>n.body.kind==='path')!
  if(b.body.kind!=='building'||r.body.kind!=='path')throw Error('需要建筑和路')
  const q=r.body.points.map(p=>worldXZ(r,p))
  return {b,r,q,entry:r.body.door,depth:b.body.depth}
}
function check(w:World){
  const {b,r,q,entry}=endpoints(w)
  assert.equal(entry!.building,b.id)
  assert.ok(dist(q.at(-1)!,doorPoint(b,entry!.side))<1e-6)
  return {b,r,q}
}
test('a road meets the last tread, not the building centre, regardless of token order, heading or scale',()=>{
  for(const span of [24,40,163])for(const from of ['南','北','东','西','西北','东南'] as const){
    const s=draft([{...road,from},house],span)
    const {b,q}=check(s.world)
    assert.deepEqual(b.position,[0,0,0])
    assert.equal(b.anchor,undefined)
    if(b.body.kind!=='building')throw Error()
    const step=entrySlabs(b.body).at(-1)!
    assert.ok(Math.abs(Math.hypot(...q[1])-step.z-step.depth/2)<1e-6)
    assert.equal(Math.max(...q[0].map(Math.abs)),span/2-1)
    const site=compile(s.world)
    // Walk the centre line, cross both doorways and continue past the back step.
    const [x,z]=q[0]
    const steps=Math.ceil(Math.hypot(x,z)*2/.125)
    let feet:[number,number,number]=[x,site.ground.roadHeight(site.ground.decks[0],0),z]
    for(let j=0;j<steps;j++)feet=walk(site,feet,-2*x/steps,-2*z/steps)
    assert.ok(Math.hypot(feet[0]+x,feet[2]+z)<.01)
  }
})
test('translation, rotation, rename, scale and endpoint alignment enter the same preview and undo',()=>{
  const s=draft(),{b,r,q}=check(s.world)
  const original=s.world
  const p=s.propose([{op:'replace',node:{...b,name:'入口',position:[1,0,-2],rotation:[0,27,0],scale:[1,1,1.3]}}])
  assert.deepEqual(p.diff.modified,[b.id,r.id])
  assert.deepEqual(check(p.world).q[0],q[0])
  assert.notDeepEqual(check(p.world).q[1],q[1])
  s.discard(p.id)
  assert.equal(s.world,original)
  const move=s.propose([{op:'replace',node:{...b,position:[2,0,0]}}])
  const updated=s.approve(move.id)
  check(readWorld(JSON.parse(JSON.stringify(updated))))
  const undo=s.undo()
  assert.equal(s.approve(undo.id),original)
  const redo=s.redo()
  assert.equal(s.approve(redo.id),updated)
})
test('lock, selected-only edits, release, deletion and invalid references are atomic',()=>{
  const s=draft(),{b,r,q}=check(s.world)
  const move={op:'replace' as const,node:{...b,position:[1,0,0] as [number,number,number]}}
  assert.throws(()=>interpret(compile(s.world),{summary:'挪动',actions:[{action:'edit',target:'selection',dx:1}]},
    {scope:'selected',selection:{ids:[b.id]}}),/终点/)
  s.approve(s.propose([{op:'lock',id:r.id,value:true}]).id)
  assert.throws(()=>s.propose([move]),/锁定/)
  assert.throws(()=>s.propose(removeNodes(compile(s.world),[b.id])),/锁定/)
  assert.equal(s.preview,undefined)
  s.approve(s.propose([{op:'lock',id:r.id,value:false}]).id)
  assert.throws(()=>s.propose([{op:'delete',id:b.id}]),/找不到/)
  const del=s.propose(removeNodes(compile(s.world),[b.id]))
  assert.deepEqual(del.world.nodes,[releaseDoor(r)])
  s.discard(del.id)
  const detached=s.propose([{op:'replace',node:releaseDoor(r)},move])
  assert.deepEqual(endpoints(detached.world).q,q)
})
test('existing owners keep their yaw, duplicate names require selection and a back approach needs a back door',()=>{
  const a=nodeSchema.parse({name:'楼',id:'a',body:{kind:'building',entry:'through'},rotation:[0,90,0]})
  const b:Node={...a,id:'b',position:[0,0,16]}
  const s=new Session({...blank(),nodes:[a,b]})
  const generate=(building:string,from:XZ,side:'back'|'front')=>interpret(compile(s.world),
    {summary:'连路',actions:[{...road,building,from,side}]},{selection:{ids:['a']}})
  assert.throws(()=>generate('楼',[80,50],'front'),/单选/)
  assert.throws(()=>generate('selection',[80,50],'back'),/门后/)
  const p=s.propose(generate('selection',[20,50],'back'))
  assert.deepEqual(p.diff.modified,[])
  check(p.world)
  assert.throws(()=>draft([{...house,entry:'front'},{...road,side:'back'}]),/后门/)
  assert.throws(()=>draft([{...house,entry:'closed'},road]),/前门/)
})

test('door links do not pretend a floating or tilted owner is reachable from the road',()=>{
  const s=draft(),{b}=check(s.world)
  const world=s.world
  for(const values of [{snap:'absolute'},{position:[0,3,0]},{rotation:[15,0,0]}]){
    const node=nodeSchema.parse({...b,...values})
    assert.throws(()=>s.propose([{op:'replace',node}]),/贴地/)
    assert.equal(s.preview,undefined)
    assert.equal(s.world,world)
  }
})
