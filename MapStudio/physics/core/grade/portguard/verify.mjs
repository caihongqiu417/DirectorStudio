import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {optionsFor,tryGuard,signature} from './index.mjs'

const [input,guard]=process.argv.slice(2)
const read=async (d,n)=>JSON.parse(await readFile(join(d,n+'.json'),'utf8'))
const report=await read(guard,'report')
const source=await read(guard,'original.take'),saved=await read(guard,'confirmed.take')
assert.equal(await signature(source),report.signature)
assert.equal(await signature(saved),report.candidate)
assert.ok(report.attempts.slice(0,-2).every(a=>a.rejected.length))
assert.deepEqual(saved.systems,source.systems)
const opts={...optionsFor(source)[0],axis:report.axis,signature:report.signature}
const p=await tryGuard(source,{...opts,stepMM:Math.abs(report.delta),maxMM:Math.abs(report.delta)},createTake)
assert.ok(p.project)
assert.equal(p.delta,report.delta)
assert.deepEqual(p.after,report.after)
const message=structuredClone(p)
assert.equal(message.approve,undefined)
assert.equal(await signature(message.project),p.candidate)
assert.deepEqual(p.project.frames,saved.frames)
await assert.rejects(p.approve({...source,title:'新版本'}))
const old=p.project.title
p.project.title='改动过的预览'
await assert.rejects(p.approve(source))
p.project.title=old
const approved=await p.approve(source)
assert.equal(await signature(approved),p.candidate)
await assert.rejects(p.undo(source))
assert.equal(await signature(await p.undo(approved)),report.signature)
console.log('双向重算、工作线程消息、确认、撤销、拒绝过期和篡改预览通过')
for(const take of [source,await read(input,'0-port.take'),await read(input,'2-port.take')]){
  const expected=await signature(take)
  const result=await tryGuard(take,{...optionsFor(take)[0],maxMM:10,signature:expected},createTake)
  assert.equal(result.project,undefined)
  assert.equal(result.approve,undefined)
  assert.equal(await signature(take),expected)
  console.log(take.title,result.note,result.before.shin,'毫米',result.attempts.length,'次')
}
