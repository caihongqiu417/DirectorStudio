import { observe, type Provider } from '../sdk/index.js'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
const base=process.env.MAP_URL||'http://127.0.0.1:47960'
const provider:Provider=async (input,signal)=>{
 const res=await fetch(base+'/api/chat',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify(input),signal})
 const out=await res.json()
 if(!res.ok)throw Error(out.error)
 return out
}
for(const f of process.argv.slice(2)){
  const image='data:image/jpeg;base64,'+(await readFile(f)).toString('base64')
  const t=performance.now()
  const x=await observe(provider,{board:{id:'r1',name:'ref',role:'view',angle:''},image},new AbortController().signal)
  console.log(basename(f),((performance.now()-t)/1000).toFixed(1),x.observation)
}
