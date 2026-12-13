import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {prepare,validate,directTake} from '../sdk/index.mjs'
import {synthesize,speakers} from '../providers/qwen-voice.mjs'
const out=process.env.NPC_OUT||'review/tmp/arc',dry=process.argv.includes('--dry')
const spec=JSON.parse(readFileSync('examples/eclipse.json'))
const cache=join(out,'voices')
mkdirSync(cache,{recursive:true})
const beats=spec.pins.map(({actor,target,action,text},i)=>{
  const isSkill=spec.skills.includes(action)
  return {actor,target,text,skill:isSkill?action:'',action:isSkill?'skill':action,attitude:i===4?'ask':'firm'}
})
async function record(items){
  if(dry)return items.map(i=>Buffer.alloc(i.text?1600*(i.text==='退下！'?24:Math.ceil(i.text.length*5.4)):0))
  const files=items.map(({voice,text})=>join(cache,createHash('sha256').update(speakers[voice]+'|'+text).digest('hex')+'.pcm'))
  const needed=items.map((x,i)=>i).filter(i=>items[i].text&&!existsSync(files[i]))
  if(needed.length){
    const sounds=await synthesize(needed.map(i=>items[i]),{onMetrics:metrics=>console.log(metrics)})
    sounds.forEach((data,j)=>writeFileSync(files[needed[j]],data))
  }
  return files.map((path,i)=>items[i].text?readFileSync(path):Buffer.alloc(0))
}
const t=await prepare({...spec,beats},{workshop:true,synthesize:record})
const take=directTake({...t,...spec,cues:t.cues.map((c,i)=>({...c,director:{...c.director,...spec.directions.find(p=>p.shot===i+1)}}))})
take.model='破阵 · 四人战斗编排';take.voice='qwen'
delete take.timing
console.log(take.frames,take.cues.map(({frame,frames,text,director:d})=>[frame,frames,text,d.result]))
writeFileSync(join(out,dry?'dry.take.json':'eclipse.take.json'),JSON.stringify(validate(take)))
