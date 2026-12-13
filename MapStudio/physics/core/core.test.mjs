import test from 'node:test'
import assert from 'node:assert/strict'
import {createTimeline} from './index.mjs'
import {createSession,createTake} from './take.mjs'
import {edited} from './studio/edit.mjs'

const stub=step=>({step,snapshot:()=>null,restore(){}})

test('dynamic poses, world anchors and normals follow the solver even for a rotation-only patch',()=>{
  const original={id:'p',mode:'dynamic',position:[0,0,1],rotation:[0,0,0,1],
    anchors:[{position:[1,0,1],worldNormal:[1,0,0]}],proxies:[{position:[0,0,2],rotation:[0,0,0,1]}]}
  const systems={rigid:stub(()=>({bodies:[{id:'p',rotation:[0,1,0,0]}]}))}
  const time=createTimeline({length:3,fps:24,sample:()=>({bodies:[original]}),systems})
  systems.rigid=null
  try{
    const body=time.at(0).bodies[0]
    assert.deepEqual(body.anchors[0].position,[-1,0,1])
    assert.deepEqual(body.anchors[0].worldNormal,[-1,0,0])
    assert.deepEqual(body.proxies[0].position,[0,0,0])
    assert.deepEqual(body.proxies[0].rotation,[0,1,0,0])
    assert.deepEqual(original.anchors[0].position,[1,0,1])
  }finally{time.dispose()}
})

test('impulses and failed grabs only reach their consumer on the next frame, even after rewind',()=>{
  const logs=[],body={id:'b',mode:'dynamic'}
  const record=(key,f)=>logs.push([key,f.tick,f.events.map(e=>e.type)])
  const systems={
    grasp:stub(f=>{record('grasp',f);return {}}),
    rigid:stub(f=>{
      record('rigid',f)
      return {bodies:[{id:'b',position:[f.tick,0,0]}],events:f.tick?[]:[{type:'rigid.missed'}]}
    }),
    environment:stub(f=>({channels:{environment:{feedback:f.tick?[]:[{body:'b',impulse:[1,0,0]},
      {body:'absent',impulse:[1,0,0]}],impulses:[{body:'b',impulse:[3,0,0]}]}}}))
  }
  const time=createTimeline({length:4,fps:24,systems,interval:1,sample:()=>({bodies:[body]})})
  try{
    assert.deepEqual(time.at(2).events,[])
    assert.deepEqual(logs.slice(2),[['grasp',1,['rigid.missed']],['rigid',1,['rigid.impulse']],['grasp',2,[]],['rigid',2,[]]])
    assert.deepEqual(time.at(1).events,[])
    assert.deepEqual(logs.slice(-2),logs.slice(2,4))
  }finally{time.dispose()}
})

test('failed substep returns to last completed checkpoint and snapshots remain bounded',()=>{
  let n=0,fail=true,disposed=0
  const actors={step(f){
    n++
    if(f.tick===4&&fail){fail=false;throw Error('failed')}
    return {actors:[{id:'guest',joints:{foot:[n,0,0]}}]}
  },snapshot:()=>({n}),restore:s=>{n=s.n},dispose(){disposed++}}
  const frame={actors:[{id:'guest',joints:{hip:[1,2,3]}}]}
  const t=createTimeline({fps:24,length:10,interval:2,maxCheckpoints:2,systems:{actors},sample:()=>frame})
  assert.throws(()=>t.at(-1),/outside/)
  assert.throws(()=>t.at(9),/failed/)
  const first=t.at(9)
  assert.deepEqual(first.actors[0].joints,{foot:[10,0,0],hip:[1,2,3]})
  assert.deepEqual(t.checkpoints,[-1,7,9])
  first.actors[0].joints.hip[0]=8
  assert.equal(t.at(9).actors[0].joints.hip[0],1)
  assert.equal(t.at(3).actors[0].joints.foot[0],4)
  assert.deepEqual(frame.actors[0].joints,{hip:[1,2,3]})
  t.dispose();t.dispose()
  assert.equal(disposed,1)
  assert.throws(()=>t.at(0),/Disposed/)
})

test('an invalid snapshot disposes each initialized backend in reverse',()=>{
  const released=[]
  const factory=key=>()=>({...stub(()=>({})),snapshot:()=>{if(key==='rigid')throw Error('snapshot')},
    dispose(){released.push(key)}})
  const source={format:'cine/take@1',fps:30,frames:[{}],systems:{actors:{},rigid:{}}}
  assert.throws(()=>createTake(source,{actors:factory('actors'),rigid:factory('rigid')}),/snapshot/)
  assert.deepEqual(released,['rigid','actors'])
})

test('previews are isolated across editors and stale revisions, undo and redo require approval',()=>{
  const s=createSession(1,{capacity:1}),other=createSession(1)
  const old=s.propose(2),fresh=s.propose(3),unrelated=other.propose(4)
  assert.throws(()=>s.approve(unrelated.id),/Expired/)
  assert.throws(()=>s.approve(old.id),/Expired/)
  s.approve(fresh.id)
  assert.throws(()=>s.propose(4,0),/Stale/)
  s.approve(s.propose(4).id)
  const back=s.undo()
  assert.equal(s.project,4)
  s.approve(back.id)
  assert.equal(s.project,3)
  assert(!s.canUndo&&s.canRedo)
  s.discard(s.redo().id)
  s.approve(s.propose(9).id)
  assert(!s.canRedo)
})

test('editing arbitrary IDs updates only the selected authored positions and one chosen work frame',()=>{
  const body={id:'asset-07',mode:'dynamic',position:[-1,0,0]}
  const source={frames:[{},{},{}],bodies:[body],systems:{rigid:{bodies:[body]},cloth:{items:[
    {id:'fabric-13',vertices:[[1,2,3]],pins:[{index:0,position:[1,2,3]}]}]}}}
  const moved=edited(source,{id:body.id,action:'move',value:[1,0,0]})
  assert.deepEqual(moved.bodies[0].position,[0,0,0])
  assert.deepEqual(moved.systems.rigid.bodies[0].position,[0,0,0])
  assert.deepEqual(body.position,[-1,0,0])
  const shifted=edited(moved,{id:'fabric-13',action:'cloth',value:[1,0,-1]})
  assert.deepEqual(shifted.systems.cloth.items[0].pins[0].position,[2,2,2])
  const pushed=edited(shifted,{id:body.id,action:'impulse',tick:1,value:[0,.25,0]})
  assert.deepEqual(pushed.frames.map(f=>f.events?.length??0),[0,1,0])
  assert.throws(()=>edited(source,{id:body.id,action:'impulse',tick:3,value:[0,.25,0]}))
  assert.deepEqual(source.frames,[{},{},{}])
})
