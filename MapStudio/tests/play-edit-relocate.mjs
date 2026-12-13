/** node --import tsx --test tests/play-edit-relocate.mjs */
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {strFromU8,unzipSync} from 'fflate'
import { Session, blank, compile, interpret, nodeSchema, readWorld, relocate } from '../sdk/index.ts'
import { edits } from './play-edit-cases.mjs'

const road={id:'deck',name:'Deck',body:{kind:'path',use:'road',width:4,points:[[-10,0],[10,0]]}}
const prop={id:'item',name:'Box',body:{kind:'prop',asset:'crate',solid:true},position:[0,.055,0]}
const floor=(item=prop,decks=[road])=>readWorld({...blank(),nodes:[...decks,item]})
function change(w,values){
  const ops=interpret(compile(w),{summary:'Move',actions:[{action:'edit',target:'selection',...values}]},{selection:{ids:[w.nodes.at(-1).id]}})
  assert.equal(ops[0].op,'replace')
  return ops[0].node
}
test('removing a road offset is a proposal that can be discarded, confirmed and undone',()=>{
  const session=new Session(floor())
  const ops=[{op:'replace',node:change(session.world,{dz:6})}]
  const proposal=session.propose(ops)
  assert.deepEqual(proposal.world.nodes.at(-1).position,[0,0,6])
  assert.deepEqual(session.world.nodes.at(-1).position,prop.position)
  session.discard(proposal.id)
  assert.equal(session.revision,0)
  session.approve(session.propose(ops).id)
  assert.deepEqual(session.world.nodes.at(-1).position,[0,0,6])
  session.approve(session.undo().id)
  assert.deepEqual(session.world.nodes.at(-1).position,prop.position)
})
test('do not infer a drop when the author specifies Y, stays on the road or changes a different attribute',()=>{
  const w=floor()
  for(const values of [{dz:6,dy:0},{dx:4},{dz:1.99},{rename:'Other'},{yaw:90}]){
    assert.equal(change(w,values).position[1],.055)
  }
  assert.equal(change(w,{dz:6,dy:1}).position[1],1.055)
  const previous=w.nodes.at(-1),draft={...previous,position:[0,.055,6]}
  assert.equal(relocate(compile(w),previous,draft,true),draft)
  assert.equal(relocate(compile(w),previous,{...draft,position:[0,.5,6]}).position[1],.5)
})
test('anchored, absolute, tilted, elevated or unsupported objects keep their vertical semantics',()=>{
  for(const item of [
    {...prop,snap:'absolute'}, {...prop,anchor:{path:'deck',t:.5,side:0}},
    {...prop,rotation:[5,0,0]}, {...prop,position:[0,.065,0]}, {...prop,position:[0,2,0]},
    {...prop,position:[0,.055,3]}, {...prop,body:{kind:'light'}}
  ])assert.equal(change(floor(item),{dz:6}).position[1],item.position[1])
  assert.equal(change(floor(prop,[{...road,visible:false}]),{dz:6}).position[1],.055)
})
test('a table at deck height can hold the prop even when it has no walk collider',()=>{
  const raised={...road,position:[0,.745,0]}
  for(const solid of [true,false]){
    const table={id:'table',name:'Tea table',body:{kind:'prop',asset:'teatable',height:.8,solid}}
    const held={...prop,position:[0,.8,0]}
    assert.equal(change(floor(held,[raised,table]),{dz:7}).position[1],.8)
    assert.equal(change(floor(held,[raised,{...table,position:[0,0,7]}]),{dz:7}).position[1],.8)
  }
})
test('moving from a high bridge descends to a lower street, or to terrain below an overpass',()=>{
  const bridge={...road,body:{...road.body,use:'bridge'},position:[0,3,0]}
  const low={...road,id:'street',position:[0,0,7]}
  const overpass={...road,id:'high',position:[0,8,12]}
  const base=floor(prop,[bridge,low,overpass])
  const level=compile(base).ground.floor([0,0])
  const w=floor({...prop,position:[0,level,0]},[bridge,low,overpass])
  assert.equal(change(w,{dz:7}).position[1],.055)
  assert.equal(change(w,{dz:12}).position[1],0)
  assert.equal(change(w,{dz:14,dy:0}).position[1],level)
})
test('correct only visible deck contact, even when the source terrain is not flat',()=>{
  const base=floor()
  const world=readWorld({...base,terrain:{...base.terrain,form:'hills',relief:18}})
  const src=world.nodes.at(-1),site=compile(world)
  const next=change(world,{dz:14})
  assert.equal(site.ground.groundPose(next).position[1],site.ground.height([0,14]))
  assert.equal(src.position[1],.055)
  const explicit=nodeSchema.parse({...src,position:[0,.059,0]})
  assert.equal(relocate(site,explicit,{...explicit,position:[0,.059,14]}).position[1],.059)
})
if(process.env.EDIT_REPORTS)for(const c of edits)test(c.id+' picked geometry survives the SDK edit path',async()=>{
  const archive=await readFile(join(process.env.EDIT_REPORTS,c.id,'blocked.zaojing'))
  const world=readWorld(JSON.parse(strFromU8(unzipSync(archive)['world.json'])))
  const post=world.nodes.at(-1)
  assert.equal(post.name,c.post)
  const delta={dx:c.shoulder[0]-post.position[0],dz:c.shoulder[1]-post.position[2]}
  assert.equal(change(world,delta).position[1],0)
  assert.equal(change(world,{...delta,dy:0}).position[1],post.position[1])
})
