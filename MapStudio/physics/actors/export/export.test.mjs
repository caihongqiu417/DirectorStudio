import test from 'node:test'
import assert from 'node:assert/strict'
import {Euler,Quaternion} from 'three'
import {readBVH} from '../motion.mjs'
import {exportBVH} from './index.mjs'
import {curve} from './rotation.mjs'
import {verify} from './verify.mjs'

function pose(t=0){
  const j={Pelvis:[0,1,0],Spine:[0,1.15,0],Chest:[0,1.3,0],Neck:[0,1.48,0],Head:[0,1.68,0]}
  for(const [s,x] of [['Left',1],['Right',-1]]) Object.assign(j,{
    [s+'Thigh']:[.1*x,.9,0],[s+'Shin']:[.1*x,.5,.02],[s+'Foot']:[.1*x,.1,0],[s+'Toes']:[.1*x,.05,.15],
    [s+'UpperArm']:[.2*x,1.42,0],[s+'Forearm']:[.35*x,1.2,0],[s+'Hand']:[.35*x,1,.12]
  })
  const a=t*Math.PI/30,c=Math.cos(a),s=Math.sin(a)
  return Object.fromEntries(Object.entries(j).map(([k,[x,y,z]])=>[k,[c*x+s*z+.01*t,y+.2*s,c*z-s*x-2]]))
}

test('two turns, vertical and horizontal root motion, fractional fps, centimetres',()=>{
  const samples=Array.from({length:121},(_,i)=>pose(i)), copy=structuredClone(samples)
  const options={fps:24000/1001,metersPerUnit:.01}
  const text=exportBVH(samples,options)
  assert.equal(exportBVH(samples,options),text)
  assert.deepEqual(samples,copy)
  assert.equal(text.match(/CHANNELS 6/g).length,1)
  assert.equal(text.match(/End Site/g).length,5)
  assert.doesNotMatch(text,/NeckMid|NaN|Infinity/)
  const {project,three,turns}=verify(text,samples,options)
  assert.ok(project.allMm.max<1e-5 && three.allMm.max<.001)
  assert.ok(Math.abs(three.rootXZ.outputM-1.2)<1e-6)
  assert.ok(turns.eulerDeg.max<6.001 && turns.worldDeg.max<6.001)
  assert.ok(turns.perBone.LeftForeArm.localDeg.max<1e-4)
})

test('single frame and native readBVH scale, no inserted reference frame',()=>{
  const text=exportBVH([pose()],{metersPerUnit:.0254/.45})
  const result=readBVH(text)
  assert.equal(result.sourceFrames,1)
  assert.ok(Math.abs(result.samples[0].LeftToes[2]+1.85)<1e-9)
})

test('editing the left elbow rotates only its descendant hand',()=>{
  const text=exportBVH([pose()])
  const lines=text.trim().split('\n')
  const row=lines.pop(),header=lines.join('\n')
  const channels=header.split('JOINT LeftForeArm')[0].matchAll(/CHANNELS (\d+)/g)
  const index=Array.from(channels,m=>+m[1]).reduce((a,b)=>a+b,0)
  const values=row.split(' ').map(Number)
  values[index]+=30
  const edited=readBVH(header+'\n'+values.join(' '),30,1).samples[0]
  const input=pose()
  for(const [name,p] of Object.entries(input)){
    const d=Math.hypot(...p.map((x,i)=>x-edited[name][i]))
    assert.ok(name==='LeftHand'?d>.05:d<1e-8,name)
  }
  const length=j=>Math.hypot(...j.LeftHand.map((x,i)=>x-j.LeftForearm[i]))
  assert.ok(Math.abs(length(input)-length(edited))<1e-8)
  assert.ok(verify(header+'\n'+values.join(' '),[edited],{fps:30}).three.allMm.max<.001)
})

test('coincident neck, non-rigid head span and constant helper lengths',()=>{
  const samples=[pose(),pose()]
  for(const [i,j] of samples.entries()){
    j.Neck=[...j.Chest]
    j.Head=[0,1.5-.003*i,0]
  }
  const text=exportBVH(samples)
  const {fixed,project,three}=verify(text,samples,{fps:30})
  assert.equal(fixed.Neck.offsetMm,0)
  assert.ok(fixed.NeckMid.driftMm.max<.0001)
  assert.ok(three.allMm.max<.001 && project.allMm.max<.0001)
  assert.throws(()=>exportBVH(samples,{strict:true}),/frame 1 Neck->Head/)
})

test('antipodal directions, flat hip and shoulder bars',()=>{
  const samples=[pose(),pose()]
  for(const j of samples) for(const side of ['Left','Right']){
    j[side+'Thigh'][1]=j.Pelvis[1]
    j[side+'UpperArm'][1]=j.Chest[1]
  }
  const j=samples[1]
  j.RightHand=j.RightHand.map((x,i)=>2*j.RightForearm[i]-x)
  assert.ok(verify(exportBVH(samples),samples,{fps:30}).three.allMm.max<.001)
})

test('all six channel permutations and singular poses recover original rotations',()=>{
  const keys=[]
  for(const order of ['XYZ','ZYX','YZX','XZY','ZXY','YXZ']){
    const angles={X:.19,Y:.31,Z:-.75}
    // Zero middle angle makes this order the unique optimum for one key.
    // Together the +/-90 degree samples force a lock in every candidate order.
    for(const sign of [0,-1,1]){
      angles[order[1]]=sign*Math.PI/2
      keys.push(new Quaternion().setFromEuler(new Euler(angles.X,angles.Y,angles.Z,order)))
    }
  }
  const orders=new Set()
  for(const group of [keys,...keys.map(q=>[q])]){
    const {channels,angles}=curve(group.map(q=>q.toArray()))
    const order=channels.split(' ').map(c=>c[0]).join('')
    orders.add(order)
    angles.forEach((row,i)=>{
      const r=axis=>row[order.indexOf(axis)]*Math.PI/180
      const q=new Quaternion().setFromEuler(new Euler(r('X'),r('Y'),r('Z'),order))
      assert.ok(q.angleTo(group[i])<1e-6)
    })
  }
  assert.equal(orders.size,6)
})

test('actionable errors on malformed input, collapsed bones and stretching',()=>{
  assert.throws(()=>exportBVH([]),/samples/)
  for(const fps of [NaN,Infinity,0,-1]) assert.throws(()=>exportBVH([pose()],{fps}),/fps/)
  assert.throws(()=>exportBVH([pose()],{metersPerUnit:0}),/metersPerUnit/)
  for(const bad of [undefined,[1,2],[0,NaN,3],[1,,2],[1,2,3,4]]){
    assert.throws(()=>exportBVH([pose(),{...pose(),LeftHand:bad}]),/frame 1 LeftHand/)
  }
  const j=pose()
  for(const [key,value,re] of [
    ['LeftFoot',j.LeftShin,/frame 1 LeftShin->LeftFoot/],
    ['RightHand',[1,0,1],/frame 1 RightForearm->RightHand/],
    ['Head',[0,3,0],/frame 1 Neck->Head/],
    ['LeftUpperArm',[.7,1.42,0],/frame 1 Chest->.*non-rigid/],
    ['LeftThigh',j.RightThigh,/frame 1 Pelvis: degenerate/]
  ]) assert.throws(()=>exportBVH([j,{...j,[key]:value}]),re)
})
