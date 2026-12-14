import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {edited} from '../../studio/edit.mjs'
import {tryPush,signature,optionsFor} from './index.mjs'

const [dir]=process.argv.slice(2)
const load=async file=>JSON.parse(await readFile(join(dir,file+'.json'),'utf8'))
const source=await load('original.take')
const options=optionsFor(source)[0]
const moved=edited(source,{action:'move',id:options.boxId,value:[-.2,0,0]})
for(const take of [await load('guard.take'),moved]){
  const before=await signature(take)
  const trial=await tryPush(take,{...options,signature:before,axis:[1,0,0]},createTake)
  assert.equal(trial.project,undefined)
  assert.equal(trial.approve,undefined)
  assert.equal(before,await signature(take))
  console.log(take===moved?'箱子平移':'演员换位',trial.before.shin,trial.before.ticks.length,trial.note)
}
const prior=await signature(source)
for(const priority of ['distance','clearance']){
  const expected=await load(priority+'.take')
  const trial=await tryPush(source,{...options,signature:prior,priority,axis:[-1,0,0]},createTake)
  assert.ok(trial.project)
  assert.deepEqual(expected,trial.project)
  assert.deepEqual(trial.project.systems,source.systems)
  assert.equal(await signature(structuredClone(trial).project),trial.candidate)
  const title=trial.project.title
  trial.project.title='改动过的预览'
  await assert.rejects(trial.approve(source))
  trial.project.title=title
  const approved=await trial.approve(source)
  await assert.rejects(trial.undo(source))
  assert.equal(await signature(await trial.undo(approved)),prior)
  console.log(priority,trial.note)
}
const auto=await tryPush(source,{...options,signature:prior},createTake)
console.log('自动横轴',auto.note,JSON.stringify(auto.attempts.map(t=>t.rejected)))
assert.equal(await signature(source),prior)
