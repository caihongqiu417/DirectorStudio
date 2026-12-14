import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {openHoldPreview} from './review.mjs'
import assert from 'node:assert/strict'

const [job,mirror]=process.argv.slice(2).map(x=>resolve(x))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const load=(path,name)=>readFileSync(join(path,name+'.json'))
const bindings={}
for(const key of ['0','1']) {
  const plan=load(job,key+'.plan'),scan=load(job,key+'.scan')
  const {copy,candidate}=JSON.parse(scan)
  const source=readFileSync(join(job,'..','..','retreat/world-1opy8km6',key+'.directorpack'))
  const binding={copy,plan:sha(plan),scan:sha(scan),candidate}
  const preview=await openHoldPreview(binding,sha(source),plan,scan)
  const synthetic=JSON.parse(load(mirror,key+'.result'))
  assert.equal(synthetic.copy,copy)
  assert.equal(synthetic.original,JSON.parse(plan).vertices)
  assert.equal(synthetic.flags,0)
  assert(synthetic.maxErrorMm<.001)
  const {rows,...transform}=synthetic
  const report={...preview.review,mirror:transform}
  const text=JSON.stringify(report,null,2)
  writeFileSync(join(job,key+'.report.json'),text,{flag:'wx'})
  bindings[key]={...binding,report:sha(text)}
  console.log(key,report.changed,report.motion.after)
}
writeFileSync(join(job,'binding.json'),JSON.stringify(bindings,null,2),{flag:'wx'})
