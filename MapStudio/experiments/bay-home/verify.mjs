import {createHash} from 'node:crypto'
import {join,dirname,relative} from 'node:path'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {unzipSync,strFromU8} from 'fflate'
import {compile,Session,blank,walk,placeFootprint,rotate} from '../../sdk/index.ts'
import {miniSite,placeCard,stage} from '../minisets/sdk.ts'
import {addToTop,carry,byEdge,pave,pavingLine} from './edit.ts'
import {routes} from './village.mjs'
import assert from 'node:assert/strict'
const out=dirname(process.env.MAP_DIST),logs=[]
const log=v=>{console.log(v);logs.push(v)}
function load(name){
  const files=unzipSync(readFileSync(join(out,name+'.zaojing')))
  const world=JSON.parse(strFromU8(files['world.json']))
  for(const a of [...world.assets,...world.boards])assert.equal(createHash('sha256').update(files['media/'+a.hash]).digest('hex'),a.hash)
  return new Session(world)
}
const s=load('scene'),base=s.world,hashes=new Set(base.assets.map(a=>a.hash))
const group=base.nodes.find(n=>n.id==='tea').group
const members=base.nodes.filter(n=>n.group===group)
const site=compile(base)
const start=[-5.34,3.39],end=[-3.29,3.12]
for(const [u,v] of [[start,end],[end,start]]){
  const p=pavingLine(s,u,v)
  assert.deepEqual(p.diff.modified,[])
  assert.equal(p.diff.added.length,1)
  assert.throws(()=>pave(s,'gate','paving'))
  assert.equal(s.preview.id,p.id)
  s.discard(p.id)
}
for(const [u,v] of [[[-5.34,4.42],[-1.6,4.42]],[[0,10],[0,20]]]){
  assert.throws(()=>pavingLine(s,u,v))
  assert.equal(s.preview,undefined)
}
log({newLane:'双向新铺通过，横穿桌椅或入水已拒绝'})
assert.equal(members.length,10)
for(const [action,preview] of Object.entries({
  朝左:()=>carry(s,group,[0,0],30,hashes),
  朝右:()=>carry(s,group,[0,0],-30,hashes),
  南移:()=>carry(s,group,[0,.2],0,hashes),
  贴边:()=>byEdge(s,group,hashes),
})){
  const p=preview()
  assert.equal(s.world,base)
  const after=compile(p.world)
  for(const n of members)for(const m of members){
    const distance=src=>Math.hypot(...src.byId.get(n.id).position.map((x,i)=>x-src.byId.get(m.id).position[i]))
    assert.ok(Math.abs(distance(site)-distance(after))<.00001)
  }
  assert.deepEqual(base.nodes.filter(n=>n.group!==group),p.world.nodes.filter(n=>n.group!==group))
  if(action==='贴边'){
    const road=after.ground.roads.get('gate')
    let min=Infinity
    for(const n of members){
      const o=after.byId.get(n.id)
      const {width,depth}=placeFootprint(after,o)
      for(const k of [-1,1])for(let j=0;j<=50;j++)for(const [u,v] of [[k,j/25-1],[j/25-1,k]]){
        const [x,z]=rotate([u*width/2,v*depth/2],o.rotation[1])
        min=Math.min(min,road.curve.nearest([x+o.position[0],z+o.position[2]]).distance-road.width/2)
      }
    }
    assert(min>.1)
    log({action,minimumToPaving_m:min})
  }
  s.discard(p.id)
  assert.equal(s.world,base)
  log({action,unchangedNeighbours:base.nodes.length-members.length,rigidPairs:45})
}
assert.throws(()=>carry(s,group,[0,22],0,hashes))
assert.equal(s.preview,undefined)
const locked=new Session(base)
locked.approve(locked.propose([{op:'lock',id:'host',value:true}]).id)
assert.throws(()=>carry(locked,group,[.2,0],0,hashes))
assert.equal(locked.preview,undefined)
log({blocked:'涉水与锁定成员均未写入'})
const n=s.world.nodes.length
for(let i=0;i<3;i++)s.approve(addToTop(s,'tea','cup').id)
assert.equal(s.world.nodes.length,n+3)
const withCups=s.world
s.approve(carry(s,group,[0,0],30,hashes).id)
s.approve(s.undo().id)
assert.deepEqual(s.world,withCups)
s.approve(s.redo().id)
assert.equal(s.world.nodes.length,n+3)
log({extraCups:3,turnUndoRedo:true})
for(const name of ['ui-restored','reopened']){
  if(!existsSync(join(out,name+'.zaojing')))continue
  assert.deepEqual(load(name).world,base)
  log({identical:name})
}
const variant=load('ui-harbour')
const extra=load('ui-path').world
assert.deepEqual(extra.nodes.slice(0,-1),base.nodes)
const line=extra.nodes.at(-1)
assert.equal(line.body.kind,'path')
const curve=compile(extra).ground.roads.get(line.id).curve
log({uiPathMetres:curve.length,unchangedNodes:base.nodes.length})
for(const site of [compile(variant.world),compile(base)])for(const route of Object.values(routes)){
  for(const points of [route,route.slice().reverse()]){
    const [a,...path]=points
    let foot=[a[0],site.ground.floor(a,0,.48),a[1]]
    for(const [x,z] of path){
      foot=walk(site,foot,x-foot[0],z-foot[2])
      assert(Math.hypot(foot[0]-x,foot[2]-z)<.005)
    }
  }
}
log({walk:'4 条路线正反向，原版及 UI 贴边铺路版'})
const card=load('drafts/tea-card').world
for(const sign of [-1,1]){
  const target=new Session(blank('空场互换'))
  const p=stage(target,placeCard(miniSite(target.world),card,[3*sign,-4],sign*126,hashes))
  target.approve(p.id)
  assert.equal(target.world.nodes.filter(n=>n.rest).length,7)
  log({origin:[sign*3,-4],yaw:sign*126,transferred:target.world.nodes.length})
}
for(const name of ['garden','valley']){
  const external=process.env.PATTERN_SOURCE?join(relative(out,process.env.PATTERN_SOURCE),name):join('../pattern-ui03',name)
  if(!existsSync(join(out,external+'.zaojing')))continue
  const session=load(external),prior=session.world
  const road=prior.nodes.find(n=>n.body.kind==='path'&&n.body.use==='road')
  const plan=pave(session,road.id,'board')
  assert.deepEqual(plan.diff.modified,[road.id])
  session.approve(plan.id)
  session.approve(session.undo().id)
  assert.deepEqual(session.world,prior)
  log({source:name,count:prior.nodes.length,restored:true})
}
writeFileSync(join(out,'checks.json'),JSON.stringify(logs,null,2))
