import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {createTake} from '../../../index.mjs'
import {recouple,signature} from './index.mjs'
import {sampleRig} from '../feedback/chain/sample.mjs'

const [source,output]=process.argv.slice(2)
if(!source||!output)throw Error('需要原片目录和独立输出目录')
const read=async p=>JSON.parse(await readFile(p,'utf8'))
const take=await read(join(source,'original.take.json'))
const {signature:expected}=await read(join(source,'report.json'))
const {actor:id,crate:boxId}=take.metadata.port.extras
const request={id,boxId,signature:expected,axis:[1,0,0],response:{glide:.45,kneeGain:.3,footGain:.4}}
const {outputs,report}=await recouple(take,request,createTake)
await mkdir(output,{recursive:true})
const target=await mkdtemp(join(resolve(output),'run-'))
const store=(name,v)=>writeFile(join(target,name+'.json'),JSON.stringify(v),{flag:'wx'})
console.log(target)
for(const [name,{raw,project}] of Object.entries(outputs)){
  await store(name+'.take',project)
  await store(name,raw)
  const reopened=await read(join(target,name+'.take.json'))
  const replay=await sampleRig(reopened,{id,boxId,signature:raw.source},createTake)
  assert.equal(await signature(replay),await signature(raw))
  const out=report.results[name]
  out.replay=true
  out.proof=await signature(raw)
  console.log(name,'净位移毫米',out.stats.travel,'方向差',out.change.angle,'触箱帧',out.stats.ticks,'累计冲量',out.impulse)
}
assert.equal(await signature(take),expected)
await store('report',report)
