// Read a saved model draft through the same second pass the workbench uses.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {prepare} from '../sdk/index.mjs'
import {generate,shutdown} from '../providers/model.mjs'
import {synthesize} from '../providers/voice.mjs'
const read=p=>JSON.parse(readFileSync(p,'utf8'))
const source=read(process.argv[2]||'review/dialogue-cinema.json')
const spec=read(process.argv[3]||'examples/afterbell.json')
const out=process.env.NPC_OUT||'review/tmp'
mkdirSync(out,{recursive:true})
const beats=source.cues||source.draft
const draft=Object.fromEntries(beats.map((c,i)=>['shot'+(i+1),{actor:c.actor,action:c.skill||c.action,text:c.text,result:c.director?.result||c.result}]))
let calls=0
try{
  const take=await prepare(spec,{workshop:true,scriptReview:true,
    generate:r=>!calls++?{model:source.model,value:draft}:generate({...r,seed:947}),
    synthesize,signal:AbortSignal.timeout(1300000)})
  console.log(take.timing,take.cues.map(c=>[c.actor,c.text,c.reaction,c.attitude,c.director?.result]))
  writeFileSync(join(out,'table.take.json'),JSON.stringify(take))
}finally{shutdown()}
