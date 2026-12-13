import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {projectSchema} from '../../sdk/document.js'
import {createRuntime} from '../../sdk/runtime.js'
import {mixStems,mixTimeline,type Stereo} from './index.js'
import {editExample} from './example.js'
import {prepare,command,baseline,candidate} from './sources.js'
import {review} from './review.js'
import {wav} from './wav.js'

const out=process.argv[2]
if(!out)throw Error('请指定输出目录')
await mkdir(out,{recursive:true})
const engine=await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
const {hit,miss}=editExample()
const save=(name:string,value:unknown)=>writeFile(join(out,name+'.json'),JSON.stringify(value,null,2))
for(const [name,project] of Object.entries({hit,miss,hold:hit})){
  const file=join(out,name+'.skillproject')
  await writeFile(file,JSON.stringify(project,null,2))
  const opened=projectSchema.parse(JSON.parse(await readFile(file,'utf8')))
  const {options,voices,score,sequence}=prepare(opened,engine,name==='hold'?'沉稳蓄势':'轻盈流动',
    name==='hold'?'命中改用青铜':'命中改用水晶')
  const {sampleRate,events}=options
  await save(name+'.events',events)
  await save(name+'.recipe',{command,baseline,candidate,score,voices})
  const audio=(suffix:string,v:Stereo)=>writeFile(join(out,name+suffix+'.wav'),wav(v,sampleRate))
  const pcm=mixStems(options)
  await audio('',pcm)
  await audio('-before',mixTimeline({...options,mix:baseline}))
  await audio('-unducked',mixTimeline({...options,mix:{...candidate,ducking:false}}))
  await audio('-music',pcm.music)
  await audio('-sfx',pcm.sfx)
  await audio('-contacts',mixTimeline({...options,mix:{...candidate,solo:'contact'}}))
  if(name==='hit'){
    const original=prepare(opened,engine,'轻盈流动','')
    await audio('-original',mixTimeline(original.options))
  }
  const metrics=review(options,sequence,pcm,await readFile(join(out,name+'.wav')))
  await save(name+'.review',metrics)
  console.log(metrics)
  console.log(name,sequence.span,events.map(e=>e.kind+'@'+e.time))
}
