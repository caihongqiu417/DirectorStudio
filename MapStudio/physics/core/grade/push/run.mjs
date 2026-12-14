import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {audit} from '../drive/audit.mjs'
import {capture,compare} from './metrics.mjs'
import {optionsFor,signature,tryPush} from './index.mjs'

const [input,output,mode,axis='x']=process.argv.slice(2)
assert.ok(['auto','x','z'].includes(axis))
const load=async (d,file)=>JSON.parse(await readFile(join(d,file+'.json'),'utf8'))
const source=await load(input,'original.take'),reference=await load(input,'confirmed.take')
const prior=await load(input,'report')
const options={...optionsFor(source)[0],signature:await signature(source),
  axis:axis==='x'?[1,0,0]:axis==='z'?[0,0,1]:undefined}
assert.equal(options.signature,prior.signature)
assert.equal(await signature(reference),prior.candidate)
await mkdir(output,{recursive:true})
const dir=await mkdtemp(join(output,'run-'))
console.log(dir)
const save=(name,value)=>writeFile(join(dir,name+'.json'),JSON.stringify(value),{flag:'wx'})
await save('original.take',source)
await save('guard.take',reference)
for(const priority of ['distance','clearance']){
  const p=await tryPush(source,{...options,priority},createTake)
  const {project,...info}=p
  await save(priority,info)
  assert.equal(await signature(source),options.signature)
  console.log(priority,p.note)
  for(const {geometry:g,after:s,rejected} of p.attempts)
    console.log(g?.offset[0],g?.degrees,g?.toeTurn,s?.shin,s?.sole,s?.travel,rejected)
  if(!project||mode!=='--test-confirm')continue
  const message=structuredClone(p)
  assert.equal(message.approve,undefined)
  assert.equal(await signature(message.project),p.candidate)
  await assert.rejects(p.approve({...source,title:'过期'}))
  const copy=await p.approve(source)
  assert.deepEqual(copy.systems,source.systems)
  assert.deepEqual(copy.frames.map(f=>f.events),source.frames.map(f=>f.events))
  await save(priority+'.take',copy)
  const opened=await load(dir,priority+'.take')
  assert.equal(await signature(opened),p.candidate)
  const {result,rows}=audit(opened)
  assert.ok(Math.abs(result.targetShin.value+p.after.shin)<1e-5)
  assert.ok(Math.abs(result.boxTravel-p.after.travel)<1e-5)
  await save(priority+'.trace',rows)
  const restored=await p.undo(opened)
  assert.equal(await signature(restored),options.signature)
  await assert.rejects(p.undo(opened))
  await save(priority+'.verified',{result,prior:options.signature,candidate:p.candidate,undo:true,staleRejected:true})
}
const original=capture(source,options,createTake),guard=capture(reference,options,createTake)
await save('reference',{original,guard,change:compare(original,guard)})
assert.equal(await signature(await load(input,'original.take')),options.signature)
