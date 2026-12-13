import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {cpus} from 'node:os'
import {compileScore,type Score,type ScoreOptions} from './index.js'
const read=(ext:string)=>JSON.parse(readFileSync(new URL('sample/echo.'+ext+'.json',import.meta.url),'utf8'))
const g:Score=read('score'),o:ScoreOptions=read('inputs')
const t=compileScore(g,o)
assert.ok(t.ok)
assert.ok(t.events.some(e=>e.channel==='recall'&&e.frame===56))
const memory=new Map<number,string>()
for(let f=0;f<120;f++)memory.set(f,JSON.stringify(t.sample(f)))
let count=0
for(let i=0;i<10000;i++){
  const f=(i*73+13)%120
  assert.equal(JSON.stringify(t.sample(f)),memory.get(f))
  count++
}
const batch=(n:number,run:(i:number)=>void)=>{
  const durations=[]
  for(let j=0;j<23;j++){
    const start=performance.now()
    for(let i=0;i<n;i++)run(i)
    if(j>=3)durations.push((performance.now()-start)*1000/n)
  }
  durations.sort((a,b)=>a-b)
  return {medianUs:durations[9],p95Us:durations[18]}
}
let visits=0
const compile=batch(50,()=>{visits+=compileScore(g,o).events.length})
const seek=batch(5000,i=>{visits+=t.sample((i*73+13)%120).active.length})
console.log(JSON.stringify({cpu:cpus()[0].model,node:process.version,nodes:g.nodes.length,edges:g.edges.length,
  events:t.events.length,end:t.end,count,visits,compile,seek},null,2))
