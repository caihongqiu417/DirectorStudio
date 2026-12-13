import test from 'node:test'
import assert from 'node:assert/strict'
import {reblock} from './index.mjs'

function take(actors,systems={}){
  // Reuse the input references on purpose. Each key must be transformed once.
  return {format:'cine/take@1',fps:24,systems,frames:Array(10).fill({actors}),
    bodies:[{id:'prop',position:[1,2,3],rotation:[0,0,0,1]}]}
}
const close=(a,b)=>{
  assert.equal(a.length,b.length)
  a.forEach((x,i)=>assert.ok(Math.abs(x-b[i])<1e-10,JSON.stringify([a,b])))
}
const identity=[0,0,0,1]
const palm=(x,z)=>({palm:[x,1,z],elbow:[x+.2,1,z],wrist:[x+.1,1,z],
  normal:[1,0,0],rotation:identity,forearmRotation:identity,pads:{a:[x,1,z+.02],b:[x,1,z+.04]},
  fingers:Object.fromEntries(['thumb','index','middle','ring','little'].map((k,n)=>
    [k,[[x+.02*n,1,z],[x+.02*n,1,z+.04],[x+.02*n,1,z+.08]]]))})
test('改名、双人四手、掌垫与十指，半圈换位后反向复原',()=>{
  for(const id of ['A','接收人乙','__proto__']){
    const a={id,joints:{},hands:{right:palm(2,4),left:palm(1,4)}}
    const b={id:'B',hands:{right:palm(2,3),left:palm(1,3)}}
    const original=take([a,b]),before=structuredClone(original)
    const {project}=reblock(original,{id,offset:[3,2,1],yaw:Math.PI})
    assert.deepEqual(original,before)
    assert.deepEqual(project.bodies,original.bodies)
    for(const {actors:[x,y]} of project.frames){
      assert.deepEqual(y,b)
      close(x.hands.left.palm,[4,3,5])
      close(x.hands.right.palm,[3,3,5])
      for(const side of ['left','right']){
        const h=x.hands[side],old=a.hands[side]
        const point=([x,y,z])=>[5-x,y+2,9-z]
        for(const k of ['palm','elbow','wrist'])close(h[k],point(old[k]))
        for(const [k,p] of Object.entries(old.pads))close(h.pads[k],point(p))
        for(const [k,chain] of Object.entries(old.fingers))
          chain.forEach((p,i)=>close(h.fingers[k][i],point(p)))
        close(h.rotation,[0,1,0,0])
        close(h.forearmRotation,[0,1,0,0])
        close(h.normal,[-1,0,0])
      }
    }
    const back=reblock(project,{id,offset:[-3,-2,-1],yaw:-Math.PI}).project
    const h=back.frames[4].actors[0].hands.right
    close(h.palm,a.hands.right.palm)
    close(h.rotation,identity)
    close(h.fingers.index[2],a.hands.right.fingers.index[2])
  }
})
test('首帧骨盆作转心，保留走位轨迹，关节旋转按世界轴左乘',()=>{
  const id='main',r=Math.SQRT1_2
  const mk=x=>({id,joints:{Pelvis:[x,1,1],RightHand:[x+1,2,1]},rotations:{RightHand:[r,0,0,r]}})
  const source=take([mk(3)],{environment:{probes:[{actor:id,offset:[1,0,0]},{body:'prop',offset:[1,0,0]}]}})
  source.frames[2]={actors:[mk(5)]}
  const {project}=reblock(source,{id,offset:[1,0,1],yaw:Math.PI/2})
  const a=project.frames[2].actors[0]
  close(a.joints.Pelvis,[4,1,0])
  close(a.joints.RightHand,[4,2,-1])
  close(a.rotations.RightHand,[.5,.5,-.5,.5])
  close(project.systems.environment.probes[0].offset,[0,0,-1])
  close(project.systems.environment.probes[1].offset,[1,0,0])
})
test('同一支撑换到别处，移除旧支撑并重新识别脚底',()=>{
  const id='lead'
  const actor={id,joints:{Pelvis:[1,1,3],LeftFoot:[1,.08,3],RightHand:[1,2.235,3]}}
  const shape={id:'prop',position:[1,2,3],halfExtents:[.2,.2,.2],supports:['hand']}
  const source=take([actor],{actors:{surfaces:[shape],tracks:{[id]:{contacts:[],rig:{heel:.08}}}}})
  const moved=reblock(source,{id,offset:[.01,0,0]}).project
  const contacts=moved.systems.actors.tracks[id].contacts
  assert.equal(contacts.length,2)
  close(contacts.find(c=>c.kind==='foot').anchor,[1.01,.08,3])
  const far=reblock(moved,{id,offset:[1,0,0]}).project
  assert.deepEqual(far.systems.actors.tracks[id].contacts.map(c=>c.kind),['foot'])
  const high=reblock(moved,{id,offset:[0,1,0]}).project
  assert.equal(high.systems.actors.tracks[id].contacts.length,0)
  source.bodies[0].position[0]+=10
  const stale=reblock(source,{id,offset:[.01,0,0]})
  assert.equal(stale.project.systems.actors.tracks[id].contacts.length,1)
  assert.ok(stale.diagnostics.some(s=>s.includes('支撑面')))
})
test('只清理目标演员上次求解的握持与手部修正',()=>{
  const id='A',other={actorId:'B'},who={actorId:id}
  const source=take([{id,hands:{left:palm(1,2)}}],{grasp:{freeHandOffsets:[other,who]}})
  source.frames[0].channels={grasp:{constraints:[who,other],owners:[who,{...other,support:[who]}]}}
  const {project}=reblock(source,{id,offset:[2,0,0]})
  assert.deepEqual(project.frames[0].channels.grasp,{constraints:[other],owners:[{...other,support:[]}]})
  assert.deepEqual(project.systems.grasp.freeHandOffsets,[other])
  assert.equal(source.frames[0].channels.grasp.constraints.length,2)
})
test('演员中途出现，缺失帧保留，首帧与无效输入明确报错',()=>{
  const id='actor'
  const source=take([{id,joints:{Pelvis:[1,1,2],RightFoot:[1,.08,2]}}],{actors:{}})
  source.frames[0]={actors:[]}
  const {project}=reblock(source,{id,offset:[1,0,1]})
  assert.equal(project.frames[0].actors.length,0)
  assert.equal(project.systems.actors.tracks[id].contacts[0].start,1)
  assert.deepEqual(reblock(source,{id}).project,source)
  assert.throws(()=>reblock(source,{id:'unknown'}),/找到演员/)
  assert.throws(()=>reblock(source,{id,offset:[1,0,NaN]}),/偏移量/)
  assert.throws(()=>reblock(take([{id},{id}]),{id}),/重复/)
  assert.throws(()=>reblock(take([{id}]),{id,yaw:1}),/缺少骨盆/)
})
