import {generate,shutdown} from '../providers/model.mjs'
import {synthesize} from '../providers/qwen-voice.mjs'
import {prepare,validate} from '../sdk/index.mjs'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const out=process.env.NPC_OUT||'review/tmp/arc'
mkdirSync(out,{recursive:true})
const {cast,skills,skillSeconds,library}=JSON.parse(readFileSync('examples/eclipse.json'))
const roles=[
  ['白露','冰法师，负责诱敌，追着青岚出手。'],
  ['长风','守擂人，抢先绕过白露攻击流萤。'],
  ['流萤','给白露护阵，受到攻击会用雷光还击。'],
  ['青岚','擅长闪身的副手，故意引开白露。']
]
const input={genre:'fantasy',shotCount:9,skills,skillSeconds,library,cast:cast.map(({wardBy,...p},i)=>({
  ...p,name:roles[i][0],role:roles[i][1],...(i===0?{wardBy:cast[2].id}:{})
})),story:'擂台决胜。青岚佯攻，把白露引开。长风趁机打断流萤的护阵，白露回身救人扑空，最后长风腾空击败白露。'}
writeFileSync(join(out,'eclipse-ai.json'),JSON.stringify(input,null,2))
try{
  const take=await prepare(input,{scriptReview:true,generate:async r=>{
    const reply=await generate({...r,seed:947})
    console.log(reply.model,reply.value);writeFileSync(join(out,r.schema.properties.turn?'battle-plan.json':'battle-lines.json'),JSON.stringify(reply,null,2))
    return reply
  },workshop:true,synthesize:async(lines,o)=>{
    shutdown()
    return synthesize(lines,o)
  }})
  take.voice='qwen'
  console.log(take.frames,take.timing,take.cues.map(c=>[c.actor,c.target,c.skill,c.director.result,c.text]))
  writeFileSync(join(out,'eclipse-ai.take.json'),JSON.stringify(validate(take)))
}finally{shutdown()}
