import { blank, compile, Session, suggest, type Provider } from '../sdk/index.js'
import { writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const root=join(tmpdir(),'Zaojing-dev','proposals')
await mkdir(root,{recursive:true})
const base=process.env.MAP_URL||'http://127.0.0.1:47960'
const provider:Provider=async (input,signal)=>{
 const res=await fetch(base+'/api/chat',{method:'POST',headers:{origin:base,'Content-Type':'application/json'},body:JSON.stringify(input),signal})
 const out=await res.json()
 if(!res.ok)throw Error(out.error)
 return out
}
for(const [i,prompt] of process.argv.slice(2).entries()){
 const t=performance.now()
 const session=new Session(blank())
 try {
  const r=await suggest(provider,compile(session.world),{selection:{ids:[]}},prompt,[],new AbortController().signal)
  const result=session.propose(r.ops,r.instructions.summary)
  const scene=compile(result.world)
  const record={prompt,model:r.model,usage:r.usage,seconds:(performance.now()-t)/1000,plan:r.instructions,world:result.world}
  await writeFile(join(root,i+'.json'),JSON.stringify(record,null,2))
  console.log(i,Math.round(record.seconds),scene.objects.length,'items',JSON.stringify(r.instructions).slice(0,1100))
 }catch(e){console.log('FAIL',i,String(e).slice(0,370))}
}
