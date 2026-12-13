// 安装独立 SDK 后，在包目录运行 node examples/loadout.mjs。无需工作台或浏览器。
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {buildSequence,createRuntime,emptyProject,nearestOpponent,slotEdit} from '@skillstudio/sdk'

const wasm=await readFile(new URL(import.meta.resolve('@skillstudio/sdk/runtime.wasm')))
const runtime=await createRuntime(wasm)
export const commands=[
  '技能用突进，普攻用普攻，大招用上挑击飞',
  '技能用穿身，普攻用普攻，大招用重击再回到原地'
]

function edit(project,text,selectedId){
  const draft=slotEdit(project,text,selectedId)
  if(!draft)throw Error('无法识别技能栏指令「'+text+'」')
  return draft
}

export function createLoadout(text){
  return edit(emptyProject(),text).project
}

// 这里只交换入口引用，动作和它下面的击飞或回位分支一起换槽。
export function swapActions(project){
  const basic=project.slots.find(s=>s.role==='basic').entry
  const ultimate=project.slots.find(s=>s.role==='ultimate').entry
  const first=edit(project,'普攻用当前动作',ultimate)
  return edit(first.project,'大招用当前动作',basic).project
}

export function play(loadout,meters){
  // 三个槽按玩家给出的顺序生成独立副本。用新入口起播，原动作仍然可改。
  const {project,selectedId}=edit(loadout,'技能普攻大招')
  const [caster,opponent]=project.actors
  const start=caster.pos
  const target={...opponent,pos:{x:start.x+.8*meters,y:start.y,z:start.z+.6*meters}}
  const actors=[caster,target]
  const sequence=buildSequence(runtime,project.skills,selectedId,actors,(skill,time,snapshot)=>{
    // 无骨骼的宿主按实际位置给出胸口挂点，每次出手重新朝向对手。
    const actor=snapshot[0]
    const socket={...actor.pos,y:actor.pos.y+.6*actor.height}
    return {origins:[socket],aim:nearestOpponent(snapshot)?.pos??target.pos}
  },project.graph.edges,project.graph.behaviors)
  return {project,selectedId,actors,sequence}
}

export function summary(loadout,meters){
  const {sequence,actors}=play(loadout,meters)
  const frame=sequence.sample(sequence.span)
  const hits=frame.contacts.filter(c=>c.target===actors[1].id&&!c.immune)
  const distance=p=>Math.hypot(p.x-actors[0].pos.x,p.z-actors[0].pos.z)
  const round=x=>+x.toFixed(3)
  return {
    meters,
    actions:sequence.casts.map(c=>({name:c.skill.name,startSeconds:round(c.start)})),
    contacts:hits.map(c=>({target:c.target,timeSeconds:round(c.time)})),
    firstLandingMeters:round(distance(sequence.sample(sequence.casts[0].behavior.duration).motion[0].pos)),
    endMetersFromStart:round(distance(frame.motion[0].pos))
  }
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const output=commands.map(command=>{
    const loadout=createLoadout(command)
    return {command,near:summary(loadout,2.6),far:summary(loadout,16),
      swapped:summary(swapActions(loadout),2.6)}
  })
  console.log(JSON.stringify(output,null,2))
}
