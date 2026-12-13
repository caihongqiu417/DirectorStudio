import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {observe,type Reference} from '../sdk/index.js'
import assert from 'node:assert/strict'

const dir=process.env.MAP_REPORTS!, out=join(dir,process.env.STUDY??'lookup-'+Date.now())
const base=process.env.MAP_URL||'http://127.0.0.1:47960'
const target=process.env.MAP_SEARCH_URL||base
for(const url of [base,target])assert.equal(new URL(url).hostname,'127.0.0.1')
type Box=[number,number,number,number]
type Item={asset:string,variant:number,box:Box}
type Match={id:string,variant:number,score:number}
const inputs=join(dir,process.env.FRAMES||'visual-transfer01')
const cases:{key:string,image:string,items:Item[]}[]=JSON.parse(await readFile(join(inputs,'cases.json'),'utf8'))
const {size}=JSON.parse(await readFile(join(inputs,'audit.json'),'utf8'))
await mkdir(out)
const json=(f:string,value:unknown)=>writeFile(join(out,f+'.json'),JSON.stringify(value,null,2),{flag:'wx'})
async function send(host:string,api:string,body:unknown){
  const r=await fetch(host+'/api/'+api,{method:'POST',redirect:'error',headers:{origin:host,'Content-Type':'application/json'},body:JSON.stringify(body)})
  const result=await r.json()
  if(!r.ok)throw Error(result.error)
  return result
}
const status=await (await fetch(base+'/api/status',{redirect:'error'})).json()
assert.ok(status.local&&status.vision&&status.provider==='llama.cpp')
const report=[]
function iou(a:Box,b:Box){
  const area=(x:Box)=>(x[2]-x[0])*(x[3]-x[1])
  const common=Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]))
  return common/(area(a)+area(b)-common)
}
for(const test of cases){
  const {key,items}=test
  const image='data:image/png;base64,'+(await readFile(join(inputs,test.image))).toString('base64')
  const truth=items.map(i=>i.box.map((n,k)=>Math.round(n*999/size[k%2])) as Box)
  const ref:Reference={board:{id:'sample',name:'画面',role:'view',angle:''},image}
  const calls:unknown[]=[]
  const start=performance.now()
  let boxes:Box[]=[],error:string|undefined
  try{
    await observe(async task=>{
      const result=await send(base,'chat',{...task,seed:35})
      calls.push(result)
      boxes=result.plan.objects.map((i:any)=>i.bbox_2d)
      return result
    },ref,new AbortController().signal,'arrange')
  }catch(e){error=String(e);boxes=[]}
  const visionMs=performance.now()-start
  // Maximum IoU greedy assignment with no names, IDs or classes. The source
  // mask boxes are used only for evaluation and a separate oracle run.
  const edges=truth.flatMap((a,i)=>boxes.map((b,j)=>({i,j,value:iou(a,b)}))).sort((a,b)=>b.value-a.value)
  const hits=new Map<number,typeof edges[number]>(),used=new Set<number>()
  for(const e of edges)if(e.value>=.5&&!hits.has(e.i)&&!used.has(e.j)){hits.set(e.i,e);used.add(e.j)}
  const began=performance.now()
  const detected=boxes.length?await send(target,'search',{image,boxes}):undefined
  const searchMs=performance.now()-began
  const oracle=await send(target,'search',{image,boxes:truth})
  function measure(item:Item,row:Match[]){
    const rank=row.findIndex(m=>m.id===item.asset&&m.variant===item.variant)+1
    const byId=row.findIndex(m=>m.id===item.asset)+1
    assert.ok(rank&&byId)
    return {rank,byId,first:row.slice(0,4).map(({id,variant,score})=>({id,variant,score}))}
  }
  const rows=items.map((item,i)=>{
    const hit=hits.get(i)
    return {...item,hit,box:truth[i],oracle:measure(item,oracle.matches[i]),detected:hit&&measure(item,detected.matches[hit.j])}
  })
  await json(key,{calls,error,visionMs,boxes,rows,searchMs,model:oracle.model,rawMs:detected?.elapsedMs,extras:boxes.filter((_,j)=>!used.has(j))})
  report.push({key,visionMs,searchMs,proposals:boxes.length,rows})
  console.log(key,rows.map(r=>r.asset+'#'+r.variant+' '+r.oracle.rank+'/'+(r.detected?.rank??'-')).join('  '),error??'')
}
const rows=report.flatMap(r=>r.rows)
const metrics=(key:'oracle'|'detected')=>({
  boxes:rows.filter(r=>r[key]).length,top1:rows.filter(r=>r[key]?.rank===1).length,top3:rows.filter(r=>(r[key]?.rank??Infinity)<=3).length,
  assetTop1:rows.filter(r=>r[key]?.byId===1).length,assetTop3:rows.filter(r=>(r[key]?.byId??Infinity)<=3).length})
const counts={expected:rows.length,proposed:report.reduce((n,t)=>n+t.proposals,0),truth:metrics('oracle'),model:metrics('detected')}
await json('result',{counts,status,report})
console.log(counts)
