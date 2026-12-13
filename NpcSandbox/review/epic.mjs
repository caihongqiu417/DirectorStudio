import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {compile,prepare,validate} from '../sdk/index.mjs'
import {directTake} from '../sdk/director.mjs'
import {generate,shutdown} from '../providers/model.mjs'
import {synthesize} from '../providers/voice.mjs'
const out=process.env.NPC_OUT||'review/tmp/epic'
mkdirSync(out,{recursive:true})
const spec=JSON.parse(readFileSync(process.argv[2]||'examples/afterbell.json','utf8'))
try{
  const take=await prepare(spec,{workshop:true,generate:r=>generate({...r,seed:947}),synthesize,signal:AbortSignal.timeout(1200000)})
  const directed=directTake({...take,cues:take.cues.map((c,i)=>({...c,director:spec.directions?.find(s=>s.shot===i+1)}))})
  console.log(take.timing,directed.cues.map(c=>[c.actor,c.action,c.text,c.frames,c.director.result]))
  writeFileSync(join(out,'auto.take.json'),JSON.stringify(validate(directed)))
  shutdown()
  if(process.argv.includes('--voice')){
    const t=performance.now()
    const voice=(await import('../providers/qwen-voice.mjs')).synthesize
    const compiled=await compile(spec,directed.cues,{synthesize:voice,workshop:true})
    const result=directTake({...directed,...compiled,voice:'qwen',timing:{...take.timing,voiceMs:Math.round(performance.now()-t)},
      cues:compiled.cues.map((c,i)=>({...c,director:spec.directions?.find(s=>s.shot===i+1)}))})
    writeFileSync(join(out,'bell.take.json'),JSON.stringify(validate(result)))
    console.log(result.frames,result.timing)
  }
}finally{shutdown()}
