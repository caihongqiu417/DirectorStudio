import type { SfxKind, SfxParams, SfxPatch, SfxRecipe } from '../soundfx/recipe.js'
import {sibling} from './neighbors.js'

export type SoundEdit='text'|'quiet'|'loud'|'short'|'long'
export function selection(span:[number,number]|undefined,duration:number) {
  const [start,end]=span??[0,duration]
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>duration+1e-6||end-start<0.015)throw Error('请选择至少一小段声音')
  return {start,end:Math.min(duration,end),relative:true}
}

export function eventLength(duration:number,span:[number,number]|undefined,action:string) {
  const r=selection(span,duration)
  if(r.start!==0||r.end!==duration||!['short','long'].includes(action))return duration
  return Math.min(6,Math.max(0.15,duration*(action==='short'?0.65:1.5)))
}

export async function editSelection(base:SfxRecipe,kind:SfxKind,span:[number,number]|undefined,duration:number,action:SoundEdit,text='') {
  const sdk=await sibling('soundfx')
  sdk.validateSfx(base)
  const range=selection(span,duration)
  const entire=range.start===0 && range.end===duration
  const {events,windows,...common}=base
  const oldWindow=windows.find(w=>w.kind===kind&&w.relative&&w.start===range.start&&w.end===range.end)
  const effective:SfxParams={...common,...events[kind],...oldWindow?.patch}
  let patch:SfxPatch={}
  let result=base
  if(action==='text'){
    // Let the native planner interpret the request on the selected sound. Write only the resulting delta.
    const local:SfxRecipe={...effective,events:{},windows:[]}
    const interpreted:SfxRecipe=sdk.designSfx(text,local)
    const {events:edits,windows:timed,...global}=interpreted
    const next={...global,...edits[kind]}
    patch=Object.fromEntries(Object.entries(next).filter(([k,v])=>effective[k as keyof SfxParams]!==v))
    if(Object.keys(patch).length)result=sdk.editSfx(result,{kind,range:entire&&!oldWindow?undefined:range,patch})
    for(const w of timed){
      if(w.kind && w.kind!==kind)continue
      // The auditioned event starts at t=0, so absolute and relative windows have the same origin.
      const start=Math.max(w.start,range.start),end=Math.min(w.end,range.end)
      if(end>start)result=sdk.editSfx(result,{kind,range:{start,end,relative:true},patch:w.patch})
    }
    return result
  }
  if(action==='quiet'||action==='loud')patch={gainDb:Math.min(6,Math.max(-80,effective.gainDb+(action==='quiet'?-6:3)))}
  else {
    patch={tailMs:Math.min(2500,Math.max(1,Math.round(effective.tailMs*(action==='short'?.5:1.6))))}
    if(entire){
      // Preserve the attack when auditioning a new ending. The native time window blends its edges.
      const end=eventLength(duration,span,action)
      const start=Math.min(end/3,Math.max(.12,effective.attackMs/1000))
      return sdk.editSfx(result,{kind,range:{start,end,relative:true},patch})
    }
  }
  return sdk.editSfx(result,{kind,range:entire&&!oldWindow?undefined:range,patch}) as SfxRecipe
}
