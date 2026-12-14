import {readFile,writeFile,mkdtemp,mkdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {createTake} from '../../../index.mjs'
import {onGrade} from './ground.mjs'
import {overview,solve,signature} from './index.mjs'
import {sampleRig} from '../feedback/chain/sample.mjs'

// Keep the measured offsets and re-evaluate a different swing velocity.
const [dir,out,speed='.37']=process.argv.slice(2)
const glide=Number(speed)
if(!dir||!out||!Number.isFinite(glide)||Math.abs(glide)>1)throw Error('缺少原轨道目录、输出目录或摆动速度无效')
const load=async name=>JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))
const source=await load('original.take'),first=await load('response.take')
const report=await load('report')
assert.equal(await signature(first),report.results.response.source)
assert.equal(await signature(source),report.source)
const {feedback,options,plan}=first.metadata.recouple
const {take,passes}=onGrade(source,plan,{...options,glide},feedback)
const selection={id:plan.id,boxId:(await load('original')).boxId}
const before=await solve(source,selection,createTake)
const next=await solve(take,selection,createTake)
assert.deepEqual(take.systems,source.systems)
await mkdir(out,{recursive:true})
const target=await mkdtemp(join(resolve(out),'swing-'))
const save=(name,value)=>writeFile(join(target,name+'.json'),JSON.stringify(value),{flag:'wx'})
await save('swing.take',take)
await save('swing',next.raw)
const reopened=JSON.parse(await readFile(join(target,'swing.take.json'),'utf8'))
const replay=await sampleRig(reopened,{...selection,signature:next.raw.source},createTake)
assert.equal(await signature(replay),await signature(next.raw))
const result={...overview(before,next),glide,passes,replay:true,proof:await signature(next.raw)}
await save('report',result)
console.log(target,result.stats.travel,result.change.angle,result.stats.shin,result.stats.sole)
