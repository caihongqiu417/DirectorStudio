import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {readAssignment,parseBrief} from '../sdk/reference-brief.js'
import type {Reference} from '../sdk/index.js'
const base='http://127.0.0.1:47960',dir=process.env.MAP_REPORTS!
const folder=join(dir,process.env.STUDY!)
await mkdir(folder,{recursive:true})
if(!(await (await fetch(base+'/api/status')).json()).local)throw Error('local only')
for(const [batch,id] of [['compact7','paint-c'],['compact7','paint-e'],['mirror7','place-ac'],['mirror7','place-bc']]){
  const r=JSON.parse(await readFile(join(dir,batch,'split7-'+id+'.json'),'utf8'))
  const refs=r.source.boards.map((board:Reference['board'],i:number)=>({board,observation:r.observations[i],image:''}))
  const input=readAssignment(r.request,refs,r.context.scope)
  const response=await fetch(base+'/api/chat',{method:'POST',headers:{origin:base,'Content-Type':'application/json'},body:JSON.stringify({...input,seed:35})})
  const out=await response.json()
  await writeFile(join(folder,id+'.json'),JSON.stringify({batch,id,out},null,2))
  console.log(id,JSON.stringify(out.plan),out.error)
  if(response.ok)parseBrief(out.plan)
}
