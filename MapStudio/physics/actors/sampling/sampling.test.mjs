import test from 'node:test'
import assert from 'node:assert/strict'
import {readBVH,readAcclaim} from './index.mjs'

// A translated root turns through the Euler wrap. A second, noncommuting
// rotation on the child makes interpolation in world or Euler space fail.
const rig=[
  'HIERARCHY','ROOT Hips { OFFSET 1 2 3 CHANNELS 4 Zposition Xposition Yposition Zrotation',
  'JOINT LeftUpLeg { OFFSET 1 0 0 CHANNELS 1 Yrotation',
  'JOINT LeftLeg { OFFSET 1 0 0 CHANNELS 0 End Site { OFFSET 0 -1 0 } } } }',
  'MOTION','Frames: 3','Frame Time: 0.1','10 0 2 170 0','12 2 4 -170 120','20 4 6 0 120'
].join('\n')
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-12,actual+' vs '+expected)
const vector=(v,w)=>v.forEach((x,i)=>close(x,w[i]))
test('local shortest arcs, fixed length, real root position, continuous quaternion signs',()=>{
  const {samples,rotations,rootMotion}=readBVH(rig,20,1)
  vector(samples[1].Pelvis,[2,5,14])
  vector(samples[1].LeftThigh,[1,5,14])
  vector(samples[1].LeftShin,[.5,5,14-Math.sqrt(3)/2])
  vector(rotations[1].Pelvis,[0,0,1,0])
  const quarter=readBVH(rig,40,1).samples[1]
  const rad=175*Math.PI/180
  vector(quarter.LeftShin,[1.5+Math.cos(rad)*(1+Math.sqrt(.75)),4.5+Math.sin(rad)*(1+Math.sqrt(.75)),13])
  assert.ok(rotations[2].Pelvis[2]>0)
  samples[0].Pelvis[0]=42
  assert.equal(rootMotion[0].position[0],1)
})

test('BVH scene root remains available above animated Hips, scale applies to offsets and channels',()=>{
  const text=[
    'HIERARCHY','ROOT root { OFFSET 0 0 0 CHANNELS 2 Xposition Yrotation',
    'JOINT Hips { OFFSET 0 90 0 CHANNELS 1 Zposition',
    'JOINT Chest { OFFSET 0 60 0 CHANNELS 0 } } }',
    'MOTION','Frames: 2','Frame Time: .04','100 0 0','200 180 20'
  ].join('\n')
  const {samples,rootMotion}=readBVH(text,50,.01)
  vector(rootMotion[1].position,[1.5,0,0])
  vector(samples[1].Pelvis,[1.6,.9,0])
  vector(samples[1].Chest,[1.6,1.5,0])
})

test('trim by fractional frame or seconds, off-grid endpoint opt-in, no duplicate on grid',()=>{
  const crop=o=>readBVH(rig,16,1,o)
  const a=crop({startTime:.05,endTime:.19,includeEnd:true})
  const b=crop({startFrame:.5,endFrame:1.9,includeEnd:true})
  assert.deepEqual(a.samples,b.samples)
  vector(a.mapping.map(m=>m.sourceFrame),[.5,1.125,1.75,1.9])
  close(a.mapping[3].sourceTime,.19)
  assert.equal(a.mapping[3].time,3/16)
  assert.equal(crop({startFrame:.5,endFrame:1.9}).samples.length,3)
  assert.equal(crop({startFrame:2}).samples.length,1)
  assert.equal(crop({startTime:.125,endTime:.125}).samples.length,1)
  assert.equal(readBVH(rig,20,1,{includeEnd:true}).samples.length,5)
  const single=readBVH(rig.replace('Frames: 3','Frames: 1').split('\n').slice(0,-2).join('\r\n'))
  assert.equal(single.samples.length,1)
  const file=rig.replace('0.1','0.008333')
  assert.equal(readBVH(file).hz,120)
  assert.equal(readBVH(file,30,1,{hz:'file'}).hz,1/.008333)
  assert.equal(readBVH(file,30,1,{hz:119.88}).hz,119.88)
  assert.equal(readBVH(rig.replace('0.1','0.041708333')).hz,1/.041708333)
})

test('BVH rejects malformed hierarchy, skipped rows, corrupt channels, rates and trims',()=>{
  for (const [a,b,re] of [
    ['Yrotation','Qrotation',/channel qrotation/],['Xposition','Zposition',/duplicate channel/],
    ['LeftLeg','LeftUpLeg',/duplicate joint/],['0 -1 0','0 NaN 0',/End Site/],
    ['} } } }','} } }',/expected }/],['3\nFrame','4\nFrame',/frame count/],
    ['12 2 4','NaN 2 4',/frame 1.*hips.zposition.*NaN/],['12 2 4','12 2',/frame 1.*expected 5/],
    ['Time: 0.1','Time: 0',/Frame Time/],['MOTION','',/MOTION/]
  ]) assert.throws(()=>readBVH(rig.replace(a,b),5,1,{endFrame:0}),re)
  for (const options of [
    {startTime:-.01},{endFrame:3},{startFrame:1,endFrame:.5},{endTime:NaN},
    {endFrame:1,endTime:.1},{startFrame:null},{includeEnd:'true'},{hz:0},{fps:10}
  ]) assert.throws(()=>readBVH(rig,10,1,options))
  for (const v of [NaN,0,-1,Infinity,'25']) {
    assert.throws(()=>readBVH(rig,v),/fps/)
    assert.throws(()=>readBVH(rig,30,v),/scale/)
  }
  assert.throws(()=>readBVH(rig,1e15),/duration/)
})

const asf=[
  ':units','length .0254','angle deg',':root','order TX TY TZ RX RY RZ','axis XYZ',
  'position 0 0 0','orientation 0 0 0',':bonedata',
  'begin','name lfemur','axis 0 0 90 XYZ','length 2','direction 1 0 0','dof rx','end',
  'begin','name ltibia','axis 0 0 0 XYZ','length 1','direction 0 1 0','end',
  ':hierarchy','begin','lfemur ltibia','root lfemur','end'
].join('\n')
const amc=':DEGREES\n41\nroot 0 1 0 0 0 0\nlfemur 0\n42\nlfemur 90\nroot 2 1 0 0 0 0'
test('AMC basis, reordered hierarchy, row order, offset source numbering and exact endpoint',()=>{
  const {samples,mapping}=readAcclaim(asf,amc,240)
  vector(samples[1].LeftShin,[1+Math.SQRT2,1,-Math.SQRT2])
  vector(samples[2].LeftShin,[2,1,-2])
  assert.deepEqual(mapping.map(m=>m.sourceNumber),[41,41.5,42])
  assert.deepEqual(mapping.map(m=>[m.from,m.to,m.alpha]),[[0,0,0],[0,1,.5],[1,1,0]])
})

test('AMC checks all channels and frame numbers, ASF rejects invalid rigs',()=>{
  for (const [a,b,re] of [
    ['42','43',/frame 43 expected 42/],['42','41',/frame 41 expected 42/],
    ['lfemur 90','',/frame 42 missing lfemur/],['lfemur 90','lfemur 1e999',/frame 42 lfemur/],
    ['lfemur 90','lfemur 0\nlfemur 1',/duplicate/],['lfemur 90','xyz 90',/unknown/],
    ['lfemur 90','lfemur 90 4',/expected 1/],['DEGREES','RADIANS',/DEGREES/]
  ]) assert.throws(()=>readAcclaim(asf,amc.replace(a,b),30,120,{endFrame:0}),re)
  for (const [a,b,re] of [
    ['length .0254','length 0',/length/],['length 2','length -1',/length/],
    ['axis XYZ','axis XZY',/order/],['dof rx','dof rx rx',/dof/],
    ['root lfemur','ltibia lfemur',/cycle/],['root lfemur','root lfemur ltibia',/duplicate child/],
    ['lfemur ltibia','lfemur bogus',/bogus/],['direction 1','direction NaN',/direction/]
  ]) assert.throws(()=>readAcclaim(asf.replace(a,b),amc),re)
  assert.throws(()=>readAcclaim(asf.replaceAll('begin\nname','begin\nid 1\nname'),amc),/duplicate id/)
  assert.throws(()=>readAcclaim(asf,amc,30,Infinity),/hz/)
})
