import {parseArgs} from 'node:util'
import {join,resolve} from 'node:path'
import {mkdir,writeFile} from 'node:fs/promises'
import {createLocalMotionService} from './local.mjs'

const {values,positionals}=parseArgs({
  allowPositionals:true,
  options:Object.fromEntries(['duration','seed','mode','hand','english','out'].map(key=>[key,{type:'string'}]))
})
const request={text:positionals.join(' '),mode:values.mode,hand:values.hand,english:values.english}
for(const key of ['duration','seed'])if(values[key]!=null)request[key]=Number(values[key])
const generate=createLocalMotionService()
const start=performance.now()
const {data,...result}=await generate(request)
const elapsedMs=Math.round(performance.now()-start)
const folder=resolve(values.out??'.')
await mkdir(folder,{recursive:true})
const target=join(folder,result.filename)
await writeFile(target,new Uint8Array(data),{flag:'wx'})
console.log(JSON.stringify({request,result,target,elapsedMs},null,2))
