import {blank,compile,task,instructionSchema,interpret,Session, type IntentContext} from '../sdk/index.js'
import {writeFile} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
const base='http://127.0.0.1:47960'
const s=new Session(blank())
for(const [i,prompt] of process.argv.slice(2).entries()){
  const site=compile(s.world)
  const ctx:IntentContext={selection:{ids:[]}}
  const input=task(site,ctx,prompt)
  if(process.env.LIMIT)input.limit=Number(process.env.LIMIT)
  const t=performance.now()
  const result=await fetch(base+'/api/chat',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify(input)})
  const response=await result.json()
  console.log(prompt,Math.round(performance.now()-t),JSON.stringify(response))
  await writeFile(path.join(tmpdir(),'Zaojing-dev','ask-'+i+'.json'),JSON.stringify({prompt,response},null,2))
  if(response.error)break
  try{
    const ops=interpret(site,instructionSchema.parse(response.plan),ctx)
    const next=s.propose(ops)
    console.log(ops.length,compile(next.world).objects.length)
    s.approve(next.id)
  }catch(e){console.log(String(e).slice(0,500))}
}
