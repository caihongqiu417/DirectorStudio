import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {readAcclaim,readBVH} from './index.mjs'
import * as old from '../motion.mjs'
import {analyzeTrack,createSystem} from '../index.mjs'

const home=process.env.ACTOR_HOME
const read=path=>readFileSync(path,'utf8')
const assets=new URL('../../../../Assets/StreamingAssets/',import.meta.url)
const unit=.0254/.45, rates=[24,25,30,48,60,24000/1001]
const nums=line=>line.trim().split(/\s+/).map(Number)
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0)
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const transpose=a=>a.map((_,j)=>a.map(row=>row[j]))
const product=(a,b)=>a.map(row=>transpose(b).map(col=>dot(row,col)))
const apply=(p,m,v)=>m.map((row,i)=>p[i]+dot(row,v))
const identity=[[1,0,0],[0,1,0],[0,0,1]]

// Independent oracle for the first leg of the three known files. Use explicit
// Rz Ry Rx matrices and the relative matrix exponential, no sampler math.
function matrix(angles) {
  const rad=angles.map(x=>x*Math.PI/180)
  const [x,y,z]=rad.map(Math.cos), [s,t,u]=rad.map(Math.sin)
  return [[z*y,z*t*s-u*x,z*t*x+u*s],[u*y,u*t*s+z*x,u*t*x-z*s],[-t,y*s,y*x]]
}
function quatMatrix([x,y,z,w]) {
  return [[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
          [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
          [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]]
}
function between(a,b,t) {
  if (!t) return a
  const d=product(transpose(a),b)
  const skew=d.map((row,i)=>row.map((x,j)=>x-d[j][i]))
  const size=Math.hypot(skew[2][1],skew[0][2],skew[1][0])
  const angle=t*Math.atan2(size,d[0][0]+d[1][1]+d[2][2]-1)
  if (angle<1e-15) return a
  const k=skew.map(row=>row.map(x=>x/size)), k2=product(k,k)
  return product(a,identity.map((row,i)=>row.map((x,j)=>
    x+Math.sin(angle)*k[i][j]+(1-Math.cos(angle))*k2[i][j])))
}

function cmu(asf,amc) {
  const rest=['lhipjoint','lfemur','ltibia','lfoot'].map(name=>{
    const block=asf.split('name '+name)[1].split('end')[0]
    const length=+block.match(/length\s+(\S+)/)[1]
    const basis=matrix(nums(block.match(/axis\s+(.+?)\s+XYZ/)[1]))
    const offset=nums(block.match(/direction\s+(.+)/)[1]).map(x=>x*unit*length)
    return {basis,offset}
  })
  return amc.split(/^\d+\s*$/m).slice(1).map(block=>{
    const root=nums(block.match(/^root (.+)$/m)[1])
    const thigh=matrix(nums(block.match(/^lfemur (.+)$/m)[1]))
    const shin=matrix([+block.match(/^ltibia (.+)$/m)[1],0,0])
    const [rx,rz]=nums(block.match(/^lfoot (.+)$/m)[1])
    const r=[identity,thigh,shin,matrix([rx,0,rz])].map((m,i)=>{
      const c=rest[i].basis
      return product(product(c,m),transpose(c))
    })
    return {root:root.slice(0,3).map(x=>x*unit),offsets:[[0,0,0],...rest.map(v=>v.offset)],
      turns:[matrix(root.slice(3)),...r]}
  })
}

function bvh(text) {
  const [rig,data]=text.split('MOTION')
  const offsets=[...rig.matchAll(/OFFSET\s+(.+)/g)].slice(1,6).map(m=>nums(m[1]).map(x=>x*unit))
  return data.trim().split('\n').slice(2).map(line=>{
    const row=nums(line)
    return {root:row.slice(0,3).map(x=>x*unit),offsets,
      turns:[3,6,9,12,15].map(i=>matrix(row.slice(i,i+3).reverse()))}
  })
}

const links=['Spine Chest','Chest Neck']
for (const s of ['Left','Right']) for (const pair of ['Thigh Shin','Shin Foot','Foot Toes','UpperArm Forearm'])
  links.push(pair.split(' ').map(k=>s+k).join(' '))
const edges=links.map(s=>s.split(' '))

function verify(clip, source, stats) {
  const {fps,hz,samples,rotations,rootMotion,mapping}=clip
  const length=Math.floor((source.length-1)*fps/hz+1e-10)+1
  assert.equal(samples.length,length)
  const lengths=edges.map(([u,v])=>distance(samples[0][u],samples[0][v]))
  for (let i=0;i<length;i++) {
    const j=samples[i], q=rotations[i], m=mapping[i]
    const exact=i*hz/fps
    assert.ok(Math.abs(m.sourceFrame-exact)<1e-11 && Math.abs(m.sourceTime-i/fps)<1e-12)
    const a=source[Math.floor(exact)], b=source[Math.ceil(exact)], t=exact%1
    const root=a.root.map((x,k)=>(1-t)*x+t*b.root[k])
    stats.root=Math.max(stats.root,distance(root,j.Pelvis),distance(root,rootMotion[i].position))
    let world=identity, p=root
    for (const [k,name] of ['Pelvis',null,'LeftThigh','LeftShin','LeftFoot','LeftToes'].entries()) {
      if (k) p=apply(p,world,a.offsets[k-1])
      if (k<a.turns.length) world=product(world,between(a.turns[k],b.turns[k],t))
      if (!name) continue
      stats.fk=Math.max(stats.fk,distance(p,j[name]))
      if (k<a.turns.length) stats.matrix=Math.max(stats.matrix,distance(world.flat(),quatMatrix(q[name]).flat()))
    }
    for (const [k,v] of Object.entries(q)) {
      stats.unit=Math.max(stats.unit,Math.abs(Math.hypot(...v)-1))
      if (i) assert.ok(dot(v,rotations[i-1][k])>=0)
    }
    edges.forEach(([u,v],k)=>{
      stats.bone=Math.max(stats.bone,Math.abs(distance(j[u],j[v])-lengths[k]))
    })
  }
}

for (const [label,path,hz,count] of [
  ['original',null,120,2094],['walk','Locomotion/82_08.bvh',120,1699],['jump','Fight/Moves/run_leap.bvh',60,124]
]) test(label+' source clock, matrices, rigid lengths, 30 fps regression',{skip:!path&&!home},t=>{
  const data=path ? [read(new URL(path,assets))] : [read(join(home,'14.asf')),read(join(home,'14_31.amc'))]
  const source=path ? bvh(...data) : cmu(...data)
  assert.equal(source.length,count)
  const load=path ? readBVH : readAcclaim
  const stats={root:0,fk:0,matrix:0,unit:0,bone:0}, counts=[]
  for (const fps of [...rates,hz]) {
    const clip=load(...data,fps)
    counts.push(clip.samples.length)
    assert.equal(clip.sourceFrames,count)
    assert.equal(clip.hz,hz)
    assert.equal(clip.stride,hz/fps)
    verify(clip,source,stats)
    if (fps!==30) continue
    const before=old[load.name](...data)
    assert.deepEqual(clip.samples,before.samples)
    if (home) {
      const {raw}=JSON.parse(read(join(home,'final',label+'.json')))
      const placed=label!=='walk' ? clip.samples : clip.samples.map(row=>
        Object.fromEntries(Object.entries(row).map(([k,[x,y,z]])=>[k,[x,y+.045,z]])))
      assert.deepEqual(placed,raw)
    }
    if (label==='jump') {
      const plan=analyzeTrack(clip.samples)
      const result=createSystem({tracks:{x:plan}}).step({tick:45,time:1.5,dt:1/30,
        actors:[{id:'x',joints:clip.samples[45]}],bodies:[],events:[]})
      const actor=result.channels.actors[0]
      assert.equal(actor.contacts.length,0)
      assert.ok(Math.min(...Object.values(actor.soleGaps))>.6)
    }
  }
  t.diagnostic(JSON.stringify({label,counts,stats}))
  for (const [metric,error] of Object.entries(stats)) assert.ok(error<1e-11,metric+' '+error)
})

test('project BVH layouts at 24000/1001 fps',t=>{
  let files=0, frames=0
  for (const folder of ['Locomotion','Fight/Moves','Examples/Motions']) {
    const dir=new URL(folder+'/',assets)
    for (const name of readdirSync(dir).filter(s=>s.endsWith('.bvh'))) {
      const clip=readBVH(read(new URL(name,dir)),24000/1001)
      files++
      frames+=clip.samples.length
      assert.ok(clip.samples.length && clip.samples[0].Pelvis && clip.samples[0].LeftHand,name)
    }
  }
  assert.ok(files>0)
  t.diagnostic(JSON.stringify({files,frames}))
})

test('CMU late one-tick cuts never lose or repeat the aligned end, off-grid tail reaches AMC 2094',
  {skip:!home},()=>{
  const asf=read(join(home,'14.asf')), amc=read(join(home,'14_31.amc'))
  for (const [startTime,endTime,includeEnd] of [[17.1,17.14,true],[17.14,17.18,false]]) {
    const cut=readAcclaim(asf,amc,25,120,{startTime,endTime,includeEnd})
    assert.equal(cut.samples.length,2)
    assert.equal(cut.mapping[1].sourceFrame,cut.endFrame)
    assert.ok(Math.abs(cut.mapping[1].sourceTime-endTime)<1e-14)
  }
  const tail=readAcclaim(asf,amc,48,120,{startFrame:2089,includeEnd:true})
  assert.deepEqual(tail.mapping.map(m=>m.sourceNumber),[2090,2092.5,2094])
  const native=readAcclaim(asf,amc,120,120,{startFrame:2093})
  assert.deepEqual(tail.samples.at(-1),native.samples[0])
})

test('30 fps high seat, new samples in live solver vs archived input in live timeline',{skip:!home},async t=>{
  const {createTimeline}=await import('../../core/index.mjs')
  const take=JSON.parse(read(join(home,'final/high.json')))
  const {samples}=readAcclaim(read(join(home,'14.asf')),read(join(home,'14_31.amc')))
  assert.deepEqual(samples,take.raw)
  const frame=(i,source)=>({actors:[{id:'lead',joints:source[i]}],bodies:take.bodies[i]})
  const system=createSystem(take.config)
  const live=samples.map((_,i)=>system.step({
    tick:i,time:i/30,dt:1/30,events:[],...frame(i,samples)
  }).actors[0])
  const timeline=createTimeline({fps:30,length:take.raw.length,
    systems:{actors:createSystem(take.config)},sample:i=>frame(i,take.raw)})
  try {
    for (const i of [0,54,69,210,349,73,523,346,69]) assert.deepEqual(timeline.at(i).actors[0],live[i])
  } finally { timeline.dispose() }
  // Keep the historical solver comparison separate. Its strict regression
  // assertion lives in ../actors.test.mjs and is run unchanged.
  let changed=0, peak={meters:0}
  live.forEach(({joints},i)=>{
    let different=false
    for (const [joint,p] of Object.entries(joints)) {
      const meters=distance(p,take.actors[i].joints[joint])
      if (meters>0) different=true
      if (meters>peak.meters) peak={tick:i,joint,meters}
    }
    if (different) changed++
  })
  t.diagnostic('live solver vs archived output '+JSON.stringify({changed,peak}))
})
