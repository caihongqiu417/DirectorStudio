import {test} from 'node:test'
import assert from 'node:assert/strict'
import {footPath,steps} from './path.mjs'
import {optionsFor,strongest,tryStep,clearance,judge} from './index.mjs'

function sample(sign=1){
  const id='出镜人'+sign,boxId='道具'+sign
  const supports=[{side:'Right',start:0,end:10},{side:'Left',start:8,end:10}]
  const grade={id,supports,bedId:'地面',geometry:{original:'源',excerpt:'选段'}}
  const sourceFaces=[[0,0],[0,1]],positions=[-2,0,-2,-2,0,2,2,0,-2,2,0,2]
  const mesh={source:'源',sourceFaces,primitives:[{positions,indices:[0,1,2,2,1,3]}]}
  const proxies=[],joints={},rotations={}
  for(const [side,z] of [['Left',.3],['Right',-.3]]){
    joints[side+'Thigh']=[0,.84,z]
    joints[side+'Shin']=[.15*sign,.45,z]
    joints[side+'Foot']=[0,.045,z]
    joints[side+'Toes']=[.1*sign,.02,z]
    proxies.push({actor:id,joint:side+'Shin',radius:.04,end:side+'Foot'},
      {actor:id,joint:side+'Foot',shapes:[{type:'sphere'},{type:'sphere'}]})
    for(const k of ['Thigh','Shin','Foot','Toes'])rotations[side+k]=[0,0,0,1]
  }
  const systems={rigid:{proxies,bodies:[{id:boxId,mode:'dynamic',shape:{type:'box'}}]},
    actors:{tracks:{[id]:{rig:{heel:.045,toe:.02}}}},
    scene:{scene:{bodies:[{id:boxId,proxies:[{kind:'box'}]}],meshes:{'选段':mesh}}}}
  const metadata={sceneBase:'版本',grade,levelWalk:{},legAdjustment:{id}}
  const frames=Array.from({length:11},()=>({actors:[structuredClone({id,joints,rotations})]}))
  const boxes=frames.map((_,t)=>({kind:'box',size:[.08,.12,.12],rotation:[0,0,0,1],
    position:[sign*([4,9].includes(t)?.155:.5),.06,.3]}))
  const source={metadata,systems,frames,fps:24}
  return {source,boxes,id,boxId}
}

test('反向和换名时取当地箱面，承重时不动，也不改原工程',()=>{
  for(const sign of [1,-1]){
    const {source,boxes,id,boxId}=sample(sign)
    const before=structuredClone(source)
    const [opt]=optionsFor(source)
    assert.equal(opt.id,id)
    assert.equal(opt.boxId,boxId)
    const events=steps(source,opt,boxes)
    assert.deepEqual(events.map(e=>e.t),[4])
    assert.equal(Math.sign(events[0].shift[0]),-sign)
    const {project,edits}=footPath(source,opt,events,{speed:.096,advance:1/48})
    assert.ok(edits.length>1)
    const changes=clearance(source,project,opt,edits)
    assert.ok(changes.floorMM<1e-6&&changes.lengthMM<1e-6)
    for(const t of [8,9,10])assert.deepEqual(project.frames[t],source.frames[t])
    for(const t of project.frames.keys())assert.deepEqual(project.frames[t].actors[0].joints.RightFoot,
      source.frames[t].actors[0].joints.RightFoot)
    assert.deepEqual(before,source)
    assert.deepEqual(project.systems,source.systems)
  }
})

test('只选最深相交的连续摆动段，支持脚、远箱和关节门不产生新试拍',()=>{
  const rows=[{side:'Left',t:7,start:-2},{side:'Right',t:8,start:-3},{side:'Left',t:8,start:-4},{side:'Left',t:10,start:-3}]
  assert.deepEqual(strongest(rows),[rows[0],rows[2]])
  assert.deepEqual(strongest([]),[])
  const {source,boxes,boxId}=sample()
  const [opt]=optionsFor(source)
  let disposed=0
  const open=()=>({length:source.frames.length,dispose(){disposed++},at(t){
    return {...source.frames[t],tick:t,bodies:[{id:boxId,proxies:[boxes[t===9?9:0]]}],
      channels:{rigid:{contacts:[],proxies:source.systems.rigid.proxies.map(p=>({...p,position:[0,0,0],error:0}))}}}
  }})
  assert.ok(!tryStep(source,opt,open).project)
  assert.throws(()=>tryStep(source,opt,open,()=>{throw Error('取消')}),/取消/)
  assert.equal(disposed,2)
  source.systems.rigid.joints=[{child:boxId}]
  assert.deepEqual(optionsFor(source),[])
})

test('脚掌峰值降低同时要保住小腿、脚跟、场景反应和整段误差',()=>{
  const a={shin:{depth:16},sole:{depth:11},drift:.5,heelError:8,hit:true,over5:4,energy:200}
  const b={...a,sole:{depth:6},energy:160}
  assert.deepEqual(judge(a,b,30,false),[])
  const other={...b,shin:{depth:20},energy:220,drift:2,heelError:9,hit:false}
  assert.equal(judge(a,other,110,true).length,7)
})
