// Omit all shot assignments. The writer chooses both sides and their actions.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {prepare,validate} from '../sdk/index.mjs'
import {generate,shutdown} from '../providers/model.mjs'
import {synthesize} from '../providers/voice.mjs'
const out=process.env.NPC_OUT||'review/tmp/ferry'
mkdirSync(out,{recursive:true})
const spec=JSON.parse(readFileSync(process.argv[2]||'examples/ferry.json'))
const blocked=process.argv.includes('--blocking')
const outline=process.argv.includes('--intent')
const input={...spec,pins:outline?spec.pins:blocked?spec.pins.map(({actor,target,action,shot})=>({actor,target,action,shot})):[],shotCount:spec.shotCount||10}
const review=process.argv.includes('--review')
const replay=process.argv.includes('--check-dialogue')
const first=replay?JSON.parse(readFileSync(join(out,'unreviewed.take.json'))):null
const saved=process.argv.includes('--readback')?JSON.parse(readFileSync(join(out,'unassigned.take.json'))):null
let calls=0
try{
 const take=await prepare(input,{workshop:true,scriptReview:review,generate:r=>{
   console.log('writer pass',++calls)
   if(replay&&calls===1)return JSON.parse(readFileSync(join(out,'outline.json')))
   if(replay&&calls===2)return {model:first.model,value:Object.fromEntries(first.cues.map((c,i)=>['shot'+(i+1),{text:c.text,attitude:c.attitude}]))}
   if(saved&&calls===1)return {model:saved.model,value:Object.fromEntries(saved.cues.map((c,i)=>['shot'+(i+1),{actor:c.actor+'>'+c.target,action:c.skill||c.action,text:c.text,intent:c.text,result:c.director?.result}]))}
   return generate({...r,seed:947}).then(answer=>{
     if(r.schema.properties.shot1?.properties.intent)writeFileSync(join(out,'outline.json'),JSON.stringify(answer,null,2))
     return answer
   })
 },synthesize,signal:AbortSignal.timeout(1900000)})
 take.voice='system'
 console.log(take.frames,take.timing,take.cues.map(c=>[c.actor,c.target,c.action,c.text]))
 writeFileSync(join(out,outline?'intent.take.json':blocked?'blocking.take.json':review?'readback.take.json':'unassigned.take.json'),JSON.stringify(validate(take)))
}finally{shutdown()}
