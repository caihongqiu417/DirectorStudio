// Re-record the edited reading with the optional local CustomVoice provider.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {compile} from '../sdk/index.mjs'
import {directTake} from '../sdk/director.mjs'
import {synthesize} from '../providers/qwen-voice.mjs'
const dst=process.env.NPC_OUT||'review/tmp'
mkdirSync(dst,{recursive:true})
const json=p=>JSON.parse(readFileSync(p,'utf8'))
const spec=json('examples/afterbell.json')
const base=json(process.argv[2]||'examples/afterbell.take.json')
const text=['哥，饭都热了三回了。回家。','阿翎，走！','看着我。再说一遍。','','哥……我叫什么？','姑娘，你来找谁？']
const attitude=['soft','firm','firm','still','avoid','still']
const beats=base.cues.map(({actor,target,action,skill},i)=>({actor,target,action,skill,text:text[i],attitude:attitude[i],leadFrames:[0,0,0,0,16,12][i]}))
const start=performance.now()
beats.at(-1).reaction='stunned'
const compiled=await compile(spec,beats,{synthesize,workshop:true})
const cues=compiled.cues.map((c,i)=>({...c,director:spec.directions.find(d=>d.shot===i+1)}))
const take=directTake({...base,...compiled,cues,library:spec.library,directions:spec.directions,model:'GPT-6.3 Astra · Ultra · 改稿',voice:'qwen',timing:{voiceMs:Math.round(performance.now()-start)}})
writeFileSync(join(dst,'storm.take.json'),JSON.stringify(take))
console.log(take.timing,take.cues.map(({frame,frames,text})=>[frame,frames,text]))
