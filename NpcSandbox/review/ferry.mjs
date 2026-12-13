import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {prepare,validate} from '../sdk/index.mjs'
import {synthesize,speakers} from '../providers/qwen-voice.mjs'
const out=process.env.NPC_OUT||'review/tmp/ferry'
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const spec=read('examples/ferry.json'),lines=read('examples/ferry.lines.json')
const cache=join(out,'voices')
mkdirSync(cache,{recursive:true})
const beats=spec.pins.map(({actor,target,action},i)=>{
  const [text,attitude,leadFrames,reaction]=lines[i]
  return {actor,target,action,text,attitude,leadFrames,reaction,skill:''}
})
async function record(items){
  const files=items.map(({voice,text})=>join(cache,createHash('sha256').update(speakers[voice]+'|'+text).digest('hex')+'.pcm'))
  const needed=items.map((x,i)=>i).filter(i=>!existsSync(files[i]))
  console.log(items.map(l=>speakers[l.voice]),'missing',needed)
  if(needed.length){
    const sounds=await synthesize(needed.map(i=>items[i]),{onMetrics:metrics=>console.log(metrics)})
    sounds.forEach((data,j)=>writeFileSync(files[needed[j]],data))
  }
  return files.map(path=>readFileSync(path))
}
const take=await prepare({...spec,beats},{workshop:true,synthesize:record})
take.model='四人群戏 · 编排稿'
take.voice='qwen'
delete take.timing // Partial recording from a per-line cache is not a full synthesis benchmark.
console.log(take.frames,take.cues.map(({frame,frames,text})=>[frame,frames,text]))
writeFileSync(join(out,'ferry.take.json'),JSON.stringify(validate(take)))
