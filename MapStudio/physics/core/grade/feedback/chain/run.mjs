import {readFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {createTake} from '../../../../index.mjs'
import {signature} from '../../portguard/index.mjs'
import {sampleRig} from './sample.mjs'
import {fitRig} from './fit.mjs'
import {barriers} from './bound.mjs'
import {metrics} from './metrics.mjs'

const [folder,output,idArg,boxArg]=process.argv.slice(2)
if(!folder||!output)throw Error('需要输入目录和独立输出目录，可另传演员与箱体编号')
const read=async p=>JSON.parse(await readFile(p,'utf8'))
const take=await read(join(folder,'original.take.json'))
const expected=(await read(join(folder,'report.json'))).signature
const id=idArg??take.metadata.grade.id
const boxId=boxArg??take.metadata.port?.extras?.crate
if(!boxId)throw Error('需要实际箱体编号')
const options={id,boxId,signature:expected}
const raw=await sampleRig(take,options,createTake)
const replay=await sampleRig(await read(join(folder,'original.take.json')),options,createTake)
assert.deepEqual(replay,raw)
await mkdir(output,{recursive:true})
const target=await mkdtemp(join(resolve(output),'chain-'))
const save=(name,data)=>writeFile(join(target,name+'.json'),JSON.stringify(data),{flag:'wx'})
const report={status:'diagnostic-only',source:expected,fps:raw.fps,hz:take.systems.rigid.hz,
  frames:raw.frames.length,replay:true,barriers:[],cases:{}}
for(const [hipMM,ankleMM] of [[0,0],[0,5],[30,5],[50,5],[80,5],[100,5],[120,5]]){
  report.barriers.push(barriers(raw,{hipMM,ankleMM}))
}
const first=raw.frames[0].box.position,last=raw.frames.at(-1).box.position
report.travelXZMM=[0,2].map(k=>(last[k]-first[k])*1000)
report.travelMM=Math.hypot(...report.travelXZMM)
const common={weight:.55,limit:.07,window:2,smooth:22}
const layers={
  raw,
  pinned:fitRig(raw,{angle:65,increment:1,contact:16,limit:0,drop:0,separation:1200,smooth:100,padding:5}),
  frames:fitRig(raw,{straight:0}),
  replant:fitRig(raw,{...common,drop:.04,angle:82,contact:700,lateral:1.43,delay:.43,second:1.1,
    approach:7,hip:.7,hipDepth:.23,follow:10,separation:300,releaseCost:12},take),
  wide:fitRig(raw,{...common,drop:.02,angle:90,increment:2,contact:1600,margin:.01,lateral:1.5,
    delay:.37,second:1.05,secondIn:8,lead:14,hip:.74,hipDepth:.35,follow:6,separation:200,
    releaseCost:10,lag:1,advance:1,swingDepth:.32},take)
}
const dynamics=rows=>rows.frames.map(({tick,box,contacts,legs})=>({tick,box,contacts,legs}))
report.physics=await signature(dynamics(raw))
for(const [name,layer] of Object.entries(layers)){
  await save(name,layer)
  const saved=await read(join(target,name+'.json'))
  assert.equal(await signature(dynamics(saved)),report.physics)
  const data=metrics(raw,saved,take)
  assert.equal(data.boxMM,0)
  assert.equal(data.rotation,0)
  assert.equal(data.peak.bone.value,0)
  if(!layer.step)for(const [i,f] of saved.frames.entries())for(const side of ['Left','Right']){
    for(const end of ['Foot','Toes'])assert.deepEqual(f.joints[side+end],raw.frames[i].joints[side+end])
  }
  report.cases[name]={...data,fileSHA:await signature(saved),jointsSHA:await signature(saved.frames.map(f=>f.joints))}
}
assert.equal(await signature(take),expected)
assert.deepEqual(raw,replay)
await save('report',report)
console.log(target)
console.log('原物理轨摘要',report.physics,'总冲量',report.cases.raw.impulse,'水平净位移毫米',report.travelMM)
for(const {hipMM,ankleMM,max,blocked} of report.barriers)
  console.log('髋踝预算毫米',hipMM,ankleMM,'必穿次数',blocked.length,'下界毫米',max.depthMM,'帧号',max.tick)
for(const [key,v] of Object.entries(report.cases))
  console.log(key,'小腿估计',v.peak.shin.value,'毫米，受力期最大膝差',v.peak.loadedKnee.value,'毫米')
