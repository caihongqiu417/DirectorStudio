// Negative control. Keep the source-time curve exactly the same on another approach.
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {grounded} from '../../grade/sustain/phase.mjs'
import {trace} from '../../grade/sustain/trace.mjs'
import {signature} from '../../grade/recouple/index.mjs'

const [walk,clock,out]=process.argv.slice(2)
const read=async f=>JSON.parse(await readFile(f,'utf8'))
const other=await read(walk),source=await read(clock)
const {actor:id,crate:boxId}=other.metadata.port.extras
assert.deepEqual(other.systems,source.systems)
assert.equal(other.fps,source.fps)
const phase=source.metadata.sustain.phase
const {project,history}=grounded(other,id,phase)
assert.deepEqual(project.metadata.sustain.phase,phase)
assert.deepEqual(project.systems,other.systems)
const {raw,pressure}=await trace(project,{id,boxId})
assert.equal(raw.source,await signature(project))
const folder=await mkdtemp(join(resolve(out),'swap-'))
const write=(name,obj)=>writeFile(join(folder,name+'.json'),JSON.stringify(obj),{flag:'wx'})
await write('swap.take',project)
await write('swap',raw)
await write('match',{walk:await signature(other),clock:await signature(source),
  phase:await signature(phase),take:raw.source,proof:await signature(raw),history,pressure})
console.log(folder)
