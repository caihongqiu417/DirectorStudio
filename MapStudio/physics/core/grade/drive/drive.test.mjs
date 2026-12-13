import {test} from 'node:test'
import assert from 'node:assert/strict'
import {drivePreview} from './index.mjs'
import {rigid} from '../../../index.mjs'
import {rotate,axisAngle,add,dist} from '../../../actors/math.mjs'

function fixture(id='walker',yaw=0,offset=[0,0,0]){
  const proxies=[],q=axisAngle([0,1,0],yaw)
  const point=p=>add(rotate(q,p),offset)
  for(const s of ['Left','Right']){
    proxies.push({id:s+'h',actor:id,joint:s+'Foot',mass:1.2,maxForce:200,maxTorque:17,radius:.045})
    proxies.push({id:s+'s',actor:id,joint:s+'Shin',end:s+'Foot',radius:.047})
  }
  const frames=Array.from({length:12},(_,i)=>{
    const joints={},rotations={},x=.08*Math.min(1,i/9)
    for(const s of ['Left','Right']){
      const z=s==='Left'?0:.6
      joints[s+'Foot']=point([x,.045,z])
      joints[s+'Toes']=point([x+.12,.02,z])
      joints[s+'Shin']=point([x,.45,z])
      rotations[s+'Foot']=q.slice()
    }
    return {actors:[{id,joints,rotations}]}
  })
  return {format:'cine/take@1',frames,fps:24,systems:{
    actors:{floor:null,tracks:{[id]:{rig:{heel:.045,toe:.02},contacts:[]}}},
    rigid:{hz:144,gravity:[0,0,0],proxies,
      bodies:[{id:'block',position:point([.23,.025,0]),rotation:q,mode:'dynamic',mass:3,shape:{type:'box',size:[.1,.05,.12]}}]}}}
}

function simulate(take){
  const world=rigid.createSystem(take.systems.rigid)
  const snapshots=[]
  try{
    for(const [tick,frame] of take.frames.entries()){
      const f=world.step({...frame,tick,dt:1/take.fps})
      snapshots.push(f)
    }
  }finally{world.dispose()}
  const position=snapshots.at(-1).bodies.find(b=>b.id==='block').position
  const impulse=snapshots.flatMap(f=>f.channels.rigid.contacts).reduce((a,c)=>a+c.impulse,0)
  return {impulse,travel:dist(take.systems.rigid.bodies[0].position,position)}
}

test('只有脚尖可及，保持同一动作和力矩预算后，脚掌能推到道具',()=>{
  for(const [id,yaw,offset] of [['one',0,[0,0,0]],['转身',Math.PI/2,[2,1,3]],['back',Math.PI,[-3,0,8]]]){
    const source=fixture(id,yaw,offset),original=structuredClone(source)
    const {project,diagnostics}=drivePreview(source,{id})
    assert.deepEqual(source,original)
    assert.deepEqual(project.frames,original.frames)
    assert.deepEqual(diagnostics[0].footBudget,[1.2,200,17])
    assert.equal(project.systems.rigid.proxies.length,4)
    assert.deepEqual(project.systems.rigid.bodies,source.systems.rigid.bodies)
    assert.equal(simulate(source).impulse,0)
    const result=simulate(JSON.parse(JSON.stringify(project)))
    assert.ok(result.impulse>0&&result.travel>.005)
  }
})

test('脚掌局部方向不一致、少帧、已绑定和未完成贴地都拒绝覆盖',()=>{
  const options={id:'walker'},source=fixture(),out=drivePreview(source,options)
  assert.throws(()=>drivePreview(out.project,options),/定制/)
  source.frames[1].actors[0].joints.LeftToes[0]+=.01
  assert.throws(()=>drivePreview(source,options),/骨长/)
  source.frames[1].actors=[]
  assert.throws(()=>drivePreview(source,options),/骨点/)
  source.systems.actors.floor=0
  assert.throws(()=>drivePreview(source,options),/支撑/)
})
