import assert from 'node:assert/strict'
import {readFile,mkdtemp,mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {approach} from '../push/turn.mjs'
import {optionsFor} from '../push/index.mjs'
import {createTimeReview,signature} from './index.mjs'
import {pace} from './pace.mjs'

const [dir,output,mode]=process.argv.slice(2)
const read=async name=>JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))
const original=await read('original.take'),source=await signature(original)
const options={...optionsFor(original)[0],signature:source,axis:[1,0,0]}
const review=await createTimeReview(original,options,createTake)
await mkdir(output,{recursive:true})
const out=await mkdtemp(join(output,'review-'))
console.log(out)
const save=(name,value)=>writeFile(join(out,name+'.json'),JSON.stringify(value),{flag:'wx'})
const summary=[]
async function run(name,take){
  const sig=await signature(take)
  const result=await review(take,{trace:true})
  assert.equal(result.candidate,sig)
  assert.equal(await signature(take),sig)
  const {change:c,after:b,levels}=result
  await save(name,result)
  const row={name,accepted:result.accepted,peak:c.peak,tick:c.peakTick,rms:result.activeRms,endpoint:c.endpoint,
    first:result.end.first,last:result.end.last,count:result.end.count,half:levels[1].delta,
    shin:b.shin,sole:b.sole,ankle:b.ankle,knee:b.knee,heel:b.heelError,reasons:result.reasons}
  summary.push(row)
  console.log(name,c.peak,c.peakTick,row.first,row.last,row.half,result.accepted)
  return result
}
const control=await run('original',original)
assert.equal(control.pathAccepted,true)
assert.equal(control.change.peak,0)
for(const key of ['guard','distance','clearance']){
  const result=await run(key,await read(key+'.take'))
  assert.equal(result.pathAccepted,false)
  assert.ok(result.reasons.length)
}
const invalid=structuredClone(original)
invalid.systems.rigid.bodies.find(b=>b.id===options.boxId).mass+=1
await assert.rejects(review(invalid),/系统/)
const changed=structuredClone(original)
changed.frames[0].events=[{type:'test-change'}]
await assert.rejects(review(changed),/事件/)
await save('baseline',summary)
if(mode==='--pace'){
  const {original:base}=await read('reference')
  const plan=approach(original,options,base)
  for(const delay of [2,4,6,7,8,9,10,12]){
    for(const [moveMM,degrees,toe] of [[40,32,2],[30,30,0]]){
      const key='pace-'+delay+'-'+moveMM
      const {project}=pace(original,plan,{moveMM,degrees,toe},delay)
      await run(key,project)
    }
  }
}
assert.equal(await signature(await read('original.take')),source)
await save('summary',summary)
