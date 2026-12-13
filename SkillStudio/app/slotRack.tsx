import React,{useState} from 'react'
import {Play,X,ChevronRight} from 'lucide-react'
import type {Project} from '../sdk/document.js'
type Skill=Project['skills'][number]
import {bindSlot,unbindSlot,composeSlots} from '../sdk/loadout.js'
import {slotNames} from '../sdk/slotEdit.js'

type Role=keyof typeof slotNames
const roles=Object.keys(slotNames) as Role[]
type Props={p:Project,s?:Skill,pick:(id:string)=>void,play:(id:string)=>void,edit:(p:Project,id:string,run?:boolean)=>void,fail:(e:unknown)=>void}
export function SlotRack({p,s,pick,play,edit,fail}:Props){
  const slots=p.slots??[]
  const [order,queue]=useState<string[]>([])
  const chosen=order.flatMap(id=>slots.filter(slot=>slot.id===id))
  const ids=chosen.map(slot=>slot.id)
  function apply(fn:()=>Project){
    try{edit(fn(),s?.id??'')}catch(e){fail(e)}
  }
  function make(){
    try{
      const next=composeSlots(p,ids)
      edit(next,next.skills[p.skills.length].id,true)
      queue([])
    }catch(e){fail(e)}
  }
  return <div className="slotRack" aria-label="编辑技能栏">
    <div className="slotHead"><strong>{s?'选中 · '+s.name:'选中一段，再装进技能栏'}</strong><small>{p.skills.length}/16 段</small></div>
    <div className="slotRow">{roles.map(role=><button key={role} disabled={!s} onClick={()=>s&&apply(()=>bindSlot(p,s.id,role,s.name))}>装入{slotNames[role]}</button>)}</div>
    {!slots.length?<p>也可以直接说「技能用穿身，普攻用普攻，大招用重击再回到原地」。同一招可以装到多处。</p>:
    <><small>点招式排顺序，可重复。换入会替换该项。</small>
      {slots.map((slot,i)=><div className={'slotRow slotCard'+(s?.id===slot.entry?' picked':'')} key={slot.id}>
        <select aria-label={'第'+(i+1)+'项类型'} value={slot.role} onChange={e=>apply(()=>bindSlot(p,slot.entry,e.target.value as Role,slot.name,slot.id))}>
          {roles.map(r=><option key={r} value={r}>{slotNames[r]}</option>)}
        </select>
        <button className="slotName" title={'加入顺序 · '+slot.name} onClick={()=>queue([...ids,slot.id])}>{slot.name}</button>
        <button className="slotIcon" aria-label={'预览'+slot.name} title="查看这段蓝图并试放" onClick={()=>{pick(slot.entry);play(slot.entry)}}><Play/></button>
        <button disabled={!s||slot.entry===s.id} title={'换为选中的'+(s?.name??'动作')} onClick={()=>s&&apply(()=>bindSlot(p,s.id,slot.role,s.name,slot.id))}>换入</button>
        <button className="slotIcon" aria-label={'移出'+slot.name} title="移出技能栏，保留蓝图" onClick={()=>apply(()=>unbindSlot(p,slot.id))}><X/></button>
      </div>)}
      {chosen.length>0&&<div className="slotQueue">{chosen.map((slot,i)=><React.Fragment key={i}>{i>0&&<ChevronRight/>}<button title="点一下移除这一步" onClick={()=>queue(ids.filter((_,j)=>j!==i))}>{slot.name} ×</button></React.Fragment>)}</div>}
      <div className="slotRow"><small>{chosen.length?'生成独立副本，可逐段改':'先点上面的招式'}</small><button className="primary" disabled={!chosen.length} onClick={make}>生成连招</button></div>
    </>}
  </div>
}
