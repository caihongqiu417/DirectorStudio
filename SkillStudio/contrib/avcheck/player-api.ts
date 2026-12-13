import { sibling } from './neighbors.js'
import {editSelection,eventLength,type SoundEdit} from './scoped-sfx.js'
import {catalog,referenceDoc} from './reference-catalog.js'
import {localMusic,localSound} from './assist.js'
import type {SfxKind} from '../soundfx/recipe.js'
export interface ListenDoc {format:'avcheck/listen@1';lane:'music'|'sfx';kind:string;recipe:unknown;eventSeconds?:number;study?:string}
export interface ListenRequest {lane:'music'|'sfx';kind?:string;base?:ListenDoc;action:'load'|'reference'|'assist'|SoundEdit;text?:string;range?:[number,number];reference?:string}
export async function audition(req:ListenRequest){
  if(!['music','sfx'].includes(req.lane)||!['load','reference','text','assist','quiet','short','loud','long'].includes(req.action))throw Error('无效试听操作')
  if(req.base && (req.base.format!=='avcheck/listen@1'||req.base.lane!==req.lane))throw Error('请打开本页保存的配方')
  const rate=24000
  let duration=req.base?.eventSeconds??1.2
  if(!Number.isFinite(duration)||duration<.15||duration>6)throw Error('音效时长超出试听范围')
  const kind=req.base?.kind??req.kind??'contact',text=req.text?.trim()??''
  if(text.length>1024||['text','assist'].includes(req.action)&&!text)throw Error('请描述这段应该听起来怎样')
  const mixer=await sibling('mixlab')
  let study=req.base?.study
  let recipe,stereo,unresolved:string[]=[],decision:unknown
  if(req.lane==='music'){
    const sdk=await sibling('music')
    if(req.action==='assist'){
      const result=await localMusic(req.base?.recipe,text,study)
      recipe=result.recipe;study=result.study??study;decision=result.decision;unresolved=result.unresolved
    }else if(req.action==='text'){
      const result=sdk.planMusic(text,req.base?.recipe)
      recipe=result.recipe; unresolved=result.unresolved
    }else if(req.action==='reference'){
      recipe=(await referenceDoc(req.reference??'')).recipe
      study=catalog.find(item=>item.id===req.reference)?.study
    }
    else if(req.action==='load')recipe=req.base?.recipe??sdk.designMusic('')
    else throw Error('请用一句话描述配乐的修改')
    duration=Math.min(sdk.musicDuration(recipe),90)
    stereo=sdk.renderMusic(recipe,[],duration,rate)
  }else{
    const sdk=await sibling('soundfx')
    if(!sdk.kinds.includes(kind)||req.action==='reference')throw Error('没有这个音效声部')
    recipe=req.base?.recipe??sdk.designSfx('')
    if(req.action==='assist'){
      const result=await localSound(recipe,kind as SfxKind,req.range,text,duration)
      recipe=result.recipe;duration=result.duration;decision=result.decision;unresolved=result.unresolved
    }else if(req.action!=='load'){
      const edited=await editSelection(recipe,kind as SfxKind,req.range,duration,req.action,text)
      if(req.action==='text'&&JSON.stringify(edited)===JSON.stringify(recipe))unresolved=[text]
      duration=eventLength(duration,req.range,req.action)
      recipe=edited
    }
    const pcm=sdk.renderSfx(recipe,{kind,time:0,duration,seed:201},rate)
    stereo={left:pcm,right:pcm}
  }
  const doc:ListenDoc={format:'avcheck/listen@1',lane:req.lane,kind,recipe}
  if(req.lane==='music'&&study)doc.study=study
  if(req.lane==='sfx'&&duration!==1.2)doc.eventSeconds=duration
  return {doc,audio:Buffer.from(mixer.wav(stereo,rate)).toString('base64'),duration,unresolved,decision}
}
