import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {recommendSets} from '../sdk/minisets/index.js'
import type {Provider} from '../sdk/index.js'

const base=process.env.MAP_URL!,out=process.env.MAP_REPORTS!
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
const status=await(await fetch(base+'/api/status')).json()
assert.ok(status.ready&&status.local)
const sample=JSON.parse(await readFile(process.argv[2],'utf8'))
const catalogue=JSON.parse(await readFile('data/sets/index.json','utf8')) as {title:string,names:string[]}[]
await mkdir(out)
const rows=[]
for(const list of [catalogue,catalogue.toReversed()]){
  for(const {q,want} of sample.cases){
    const start=performance.now()
    const calls:unknown[]=[]
    const provider:Provider=async(task,signal)=>{
      const res=await fetch(base+'/api/chat',{signal,method:'POST',redirect:'error',headers:{'Content-Type':'application/json',origin:base},body:JSON.stringify({...task,seed:35})})
      assert.ok(res.ok)
      const result=await res.json()
      calls.push({task,result})
      return result
    }
    const choices=await recommendSets(list,q,provider,AbortSignal.timeout(60000))
    const got=choices.map(c=>c.title)
    const row={q,want,got,hit:want.length?want.includes(got[0]):got.length===0,extra:got.filter(c=>!want.includes(c)),ms:performance.now()-start,calls}
    console.log(q,got,row.hit)
    rows.push(row)
  }
}
await writeFile(join(out,'results.json'),JSON.stringify({model:status.model,rows},null,2),{flag:'wx'})
console.log('Top choices',rows.filter(x=>x.hit).length,'clean',rows.filter(x=>x.hit&&!x.extra.length).length,'total',rows.length)
