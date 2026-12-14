import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {edited} from '../../studio/edit.mjs'
import {audit} from '../drive/audit.mjs'
import {signature,tryGuard,optionsFor} from './index.mjs'

const [input,output,mode,axis='x']=process.argv.slice(2)
assert.ok(['auto','x','z'].includes(axis))
const load=async (d,n)=>JSON.parse(await readFile(join(d,n+'.json'),'utf8'))
const cfg=await load(input,'layout'),report=await load(input,'report')
const base=await load(input,'0-port.take')
assert.equal(await signature(base),report.routes[0].sourceHash)
const source=edited(base,{action:'actor',id:cfg.id,value:cfg.stress.offset})
source.title=cfg.title+' · '+cfg.stress.label
source.metadata.port.route=cfg.stress
await mkdir(output,{recursive:true})
const dir=await mkdtemp(join(output,'run-'))
console.log(dir)
const save=(name,value)=>writeFile(join(dir,name+'.json'),JSON.stringify(value),{flag:'wx'})
await save('original.take',source)
const prior=await signature(source),options={...optionsFor(source)[0],signature:prior,
  axis:axis==='x'?[1,0,0]:axis==='z'?[0,0,1]:undefined}
const p=await tryGuard(source,options,createTake,(mm,t)=>{if(!t)console.log(mm)})
const {project,approve,undo,...summary}=p
console.log(p.note,p.attempts.at(-2))
await save('report',summary)
assert.equal(await signature(source),prior)
assert.equal((audit(source,{reverse:false})).result.digest,report.stress.result.digest)
if(project&&mode==='--test-confirm'){
  const message=structuredClone(p)
  assert.equal(message.approve,undefined)
  assert.equal(await signature(message.project),p.candidate)
  await assert.rejects(p.approve({...source,title:'另一个版本'}))
  const copy=await p.approve(source)
  await save('confirmed.take',copy)
  const reopened=await load(dir,'confirmed.take')
  assert.equal(await signature(reopened),p.candidate)
  const {rows,result}=audit(reopened)
  await save('confirmed.trace',rows)
  const restored=await undo(reopened)
  assert.equal(await signature(restored),prior)
  await assert.rejects(p.approve(source))
  await save('check',{prior,candidate:p.candidate,result,undo:true,staleRejected:true,reopened:true})
}
