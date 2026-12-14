import {readFile} from 'node:fs/promises'
import {join,basename} from 'node:path'
import {sha} from '../pack.mjs'
import {reviewTrial} from './decision.mjs'
import assert from 'node:assert/strict'

const [grade,geometry,sweep]=process.argv.slice(2)
const json=async(...path)=>JSON.parse(await readFile(join(...path)))
const work=await json(grade,'report.json')
const check=await json(geometry,'checks.json')
assert.equal(work.status,'preview-only')
assert.equal(check.input,await sha(await readFile(join(geometry,'poses.json'))))
assert.equal(work.previews.length,check.rows.length-1)
const output=[]
for(const [i,candidate] of work.previews.entries()){
  assert.equal(candidate.signature,work.source)
  assert.equal(candidate.candidate,await sha(await readFile(join(grade,'..',candidate.file))))
  const observed=check.rows[i+1]
  assert.equal(observed.hz,work.hz)
  const name=basename(geometry)+'-'+(i+1)
  const result=(await json(sweep,'results.json')).find(r=>r.source===name)
  const rows=await json(sweep,name+'.json')
  const decision=reviewTrial(candidate,observed,rows)
  assert.equal(result.intervals,rows.length)
  assert.deepEqual(result.crossings,decision.between)
  assert.equal(result.unresolved>0,decision.unknown.length>0)
  assert.equal(result.input,check.input)
  assert.equal(result.output,await sha(await readFile(join(sweep,name+'.json'))))
  output.push(decision)
}
console.log(JSON.stringify(output))
