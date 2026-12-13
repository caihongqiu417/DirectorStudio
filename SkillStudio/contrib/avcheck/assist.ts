import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import {config,referenceDoc} from './reference-catalog.js'
import {sibling} from './neighbors.js'
import {editSelection,eventLength,type SoundEdit} from './scoped-sfx.js'
import type {SfxKind,SfxRecipe} from '../soundfx/recipe.js'
const invoke=promisify(execFile)
const helper=fileURLToPath(new URL('./local_completion.py',import.meta.url))
export const available=()=>Boolean(process.env.AVCHECK_LLAMA_DIR&&process.env.AVCHECK_MODEL)
const sounds=['quiet','loud','short','long','keep'] as const


function grammar(options:readonly string[]){return options.map(s=>JSON.stringify(s)).join(' | ')}
let running=false

async function infer(system:string,user:unknown,gbnf:string){
  if(!available())throw Error('本轮没有配置本地 CPU 模型，可用参考伴奏或波形编辑')
  if(running)throw Error('本机正在制作另一份试听')
  const model=process.env.AVCHECK_MODEL!
  const body=JSON.stringify(user).replaceAll('<','\\u003c').replaceAll('>','\\u003e')
  const prompt='<|im_start|>system\n'+system+'<|im_end|>\n<|im_start|>user\n'+body+'<|im_end|>\n<|im_start|>assistant\n'
  const start=performance.now()
  running=true
  try{
    const {stdout}=await invoke('python',['-B',helper,'-m',model,'--device','none','-ngl','0','-t','4','-tb','4',
      '-c','1536','-n','28','--temp','0','--seed','201','--no-warmup','--no-conversation','--no-display-prompt',
      '--grammar',gbnf,'-p',prompt],{windowsHide:true,timeout:60000,maxBuffer:1024*1024,cwd:process.env.AVCHECK_LLAMA_DIR})
    return {answer:stdout.trim().replace(/\s*\[end of text\]$/u,'').trim(),elapsedMs:performance.now()-start,model:basename(model),device:'CPU'}
  }finally{running=false}
}

export async function localSound(base:SfxRecipe,kind:SfxKind,range:[number,number]|undefined,text:string,duration=1.2){
  const options=['keep','quiet','loud','short','long'] as const
  const output=await infer('你是音效编辑。决定玩家最终想听到的差别，不能根据句中出现过的操作词直接执行。对现状的抱怨和目标可能方向相反。先忽略明确否定的操作；若最终要照旧，回答 0。其余只能选择一项：1 声音比现在小，2 声音比现在大，3 更早安静下来，4 更久才安静下来。若没有明确可执行的单项要求也回答 0。只输出编号。',
    {selected:kind,request:text},'root ::= [0-4]')
  if(!/^[0-4]$/.test(output.answer))throw Error('本机模型未给出有效操作')
  const read={...output,answer:options[Number(output.answer)]}
  if(!sounds.includes(read.answer as typeof sounds[number]))throw Error('本机模型未给出有效操作')
  const recipe=read.answer==='keep'?base:await editSelection(base,kind,range,duration,read.answer as SoundEdit)
  return {recipe,duration:eventLength(duration,range,read.answer),decision:read,unresolved:read.answer==='keep'?[text]:[]}
}

export async function localMusic(base:unknown,text:string,studyId=config.studies[0].id){
  const sdk=await sibling('music')
  const styles=['keep','unknown',...config.grooves.map(g=>g.id)]
  const list=styles.map((id,i)=>({number:i,meaning:id==='keep'?'不指定新风格':id==='unknown'?'未收录的风格':config.grooves.find(g=>g.id===id)!.name}))
  const system='逐项读玩家的话，各选一个编号。风格项只选肯定要求的风格，排除被拒绝的风格；只有肯定要求未收录风格才选 1。情绪项：0 照旧，1 放松，2 紧张；从空白开始时选择玩家想听到的感觉；已有曲子时保留未提及的感觉。平衡项：0 照旧，1 玩家明确希望退到背景让人说话或减轻音量，2 加强音乐的存在感。三项独立判断，修改一项时保留其他未提及项。按“风格编号|情绪编号|平衡编号”输出。'
  const output=await infer(system,{styles:list,current:base?'已有配乐':'从空白开始',request:text},
    'root ::= ('+grammar(list.map(item=>String(item.number)))+') "|" [0-2] "|" [0-2]')
  const ids=output.answer.split('|').map(Number)
  if(ids.length!==3||ids.some(v=>!Number.isInteger(v))||!styles[ids[0]])throw Error('本机模型未给出有效编配')
  const style=styles[ids[0]],feel=['keep','ease','build'][ids[1]],balance=['keep','back','front'][ids[2]]
  const read={...output,answer:[style,feel,balance].join('|')}
  const original=sdk.musicSchema.parse(base??sdk.designMusic(''))
  if(style==='unknown')return {recipe:original,decision:read,unresolved:[text]}
  const study=config.studies.find(item=>item.id===studyId)
  if(!study)throw Error('没有这套和弦参考')
  const source=style==='keep'?original:(await referenceDoc(style+'-'+study.id)).recipe
  if(base && style!=='keep'){
    source.seed=original.seed;source.bpm=original.bpm;source.master=original.master;source.room=original.room;source.humanize=original.humanize;source.response=original.response
  }
  const changes=[]
  if(feel!=='keep'){
    changes.push({op:'bpm',value:Math.max(48,Math.min(180,Math.round(source.bpm*(feel==='ease'?.9:1.12))))})
    for(const section of source.sections)changes.push({op:'level',section:section.id,layer:'drum',gain:Math.min(2,section.mix.drum*(feel==='ease'?.72:1.17))})
  }
  if(balance!=='keep')changes.push({op:'mix',key:'master',value:Math.min(1,source.master*(balance==='back'?.7:1.18))})
  const result=sdk.applyMusicProposal(source,{changes,unresolved:[]})
  return {recipe:result.recipe,study:style==='keep'?undefined:study.id,decision:read,unresolved:[]}
}
