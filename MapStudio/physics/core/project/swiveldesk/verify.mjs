import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import {prepare} from './data.mjs'
import {sha} from '../pack.mjs'
import assert from 'node:assert/strict'

const [home,id='editor-PU88Nm',check='check-UMkS3T',
  digest='12d4fe2b106015aa10c2ce8ddb8e12c025ab831ef4e3c00fbb56dadacee64d9f',
  result='6037000eb9a9c1e1db43bd4b4605407650f2c4e88aac3145c4622063bce1ab55']=process.argv.slice(2)
assert(/^editor-[a-zA-Z0-9_-]+$/.test(id)&&/^check-[a-zA-Z0-9_-]+$/.test(check))
const dir=join(home,'swiveldesk',id)
const jobs=await prepare(home)
const page=await readFile(join(dir,'index.html'))
const report=await readFile(join(dir,check,'report.json'))
assert.equal(await sha(page),digest)
assert.equal(await sha(report),result)
const data=Buffer.from(JSON.stringify(jobs))
assert(page.includes('>'+data.toString('base64')+'</script>'))
assert.deepEqual(JSON.parse(await readFile(join(dir,'review.json'))),
  {digest:await sha(data),html:digest,seals:jobs.map(j=>j.seal)})
const {completed,editor,records,movies,errors,network,cancelled,rejected}=JSON.parse(report)
assert(completed&&editor===digest)
assert.deepEqual([errors,network,cancelled,rejected],[[],[],2*jobs.length,3*jobs.length])
assert.equal(records.length,jobs.length*7)
assert.equal(movies.length,jobs.length*6)
for(const job of jobs){
  const match=x=>x.work===job.i&&x.mode===job.mode
  const plan=['parent','candidate','parent','original','parent','candidate','original']
  const actions=['parent','candidate','undo','undo','redo','redo','undo']
  assert.deepEqual(records.filter(match),plan.map((key,i)=>({
    work:job.i,mode:job.mode,action:actions[i],key,hash:job.seal[key]})))
  const {duration,fps}=job.evidence.report.receipt
  for(const [kind,clips] of Object.entries(job.clips))for(const side of Object.keys(clips)){
    const views=movies.filter(v=>match(v)&&v.kind===kind&&v.side===side)
    assert.equal(views.length,1)
    const [m]=views
    assert.equal(m.count,kind==='seam'?job.rows.length/4:duration)
    assert(m.frames>=m.count&&m.rate===1&&m.dropped===0&&Math.abs(m.end*fps-m.count)<.1)
  }
}
console.log({jobs:jobs.length,movies:movies.length,frames:movies.reduce((s,m)=>s+m.count,0),
  downloads:records.length,cancelled,rejected,network,errors})
