// Rehearse an AI pickup without recording the five other lines again.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {revise} from '../sdk/index.mjs'
import {generate,shutdown} from '../providers/model.mjs'
import {synthesize} from '../providers/voice.mjs'
const path=process.argv[2]||'examples/table.take.json'
const take=JSON.parse(readFileSync(path,'utf8'))
const index=4
const {actor,target,action,text,skill}=take.cues[index]
const instruction='她知道自己叫什么。她想看看对方还认不认得她，等对方说出自己的名字。只问一个短问题，别提人名。'
const calls=[]
const out=process.env.NPC_OUT||'review/tmp'
mkdirSync(out,{recursive:true})
try{
  const edited=await revise({take,index,beat:{actor,target,action,text,skill},instruction},{synthesize,
    generate:async r=>{const v=await generate(r);calls.push(v.value.text);return v},signal:AbortSignal.timeout(850000)})
  for(let i=0;i<6;i++)if(i!==index)assert.equal(take.cues[i].pcm,edited.cues[i].pcm)
  console.log({text,calls,frames:[take.frames,edited.frames]})
  writeFileSync(join(out,'pickup.npc.json'),JSON.stringify(edited))
}finally{shutdown()}
