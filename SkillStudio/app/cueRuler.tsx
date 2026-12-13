import React,{useRef,useState} from 'react'
import {Plus} from 'lucide-react'
import {actionDuration,type Project} from '../sdk/document.js'
import type {GraphEdge} from '../sdk/graph.js'
import type {Sequence} from '../sdk/kit.js'
import type {Skill} from '../sdk/model.js'

type Props={p:Project,skill:Skill,edges:GraphEdge[],time:number,sequence?:Sequence,seek:(t:number)=>void,
  selected:string,pick:(id:string)=>void,add:(key:string,wait:number)=>void,move:(e:GraphEdge,wait:number)=>void}
const choices={dash:'突进',shield:'护盾',flight:'飞行技能',blink:'闪现',return:'回身',delay:'等待'}
const seconds=(s:number)=>+s.toFixed(3)+' 秒'

// All positions are relative to this gesture. Dragging only scrubs. One pointer
// release creates one candidate, so history has no intermediate frame edits.
export function CueRuler({p,skill,edges,sequence,time,seek,selected,pick,add,move}:Props){
  const bar=useRef<HTMLDivElement>(null)
  const [drag,setDrag]=useState<{id:string,frame:number}>()
  const [insert,setInsert]=useState<number>()
  const b=p.graph?.behaviors?.[skill.id],fps=p.fps
  const cues=edges.filter(e=>e.from===skill.id&&e.when==='start')
  const last=Math.min(15*fps,Math.ceil(fps*Math.max(1,b?.duration??actionDuration(skill),...cues.map(e=>e.wait+.15))))
  const n=Math.round(time*fps)
  const frame=drag?.frame??Math.max(0,Math.min(last,n))
  const left=(f:number)=>100*f/last+'%'
  const at=(clientX:number)=>{
    const r=bar.current!.getBoundingClientRect()
    return Math.max(0,Math.min(last,Math.round((clientX-r.left)/r.width*last)))
  }
  const mark=b?b.duration:skill.release
  const used:number[][]=[]
  return <div className="cueRuler">
    <div className="cueClock"><b>{frame} 帧</b><small>{seconds(frame/fps)}</small></div>
    <div className="cueTrack" ref={bar}>
      <div className="cueGuide" style={{left:left(Math.min(last,Math.ceil(mark*fps-1e-8)))}}><span>{b?'结束':'出手'} {seconds(mark)}</span></div>
      <input type="range" min={0} max={last} step={1} value={frame} aria-label="本招时间尺"
        onChange={e=>seek(e.target.valueAsNumber/fps)}/>
      <i className="cueNeedle" style={{left:left(frame)}}/>
      {!cues.length&&<small className="cueHelp">拖到想加效果的那一刻</small>}
      {cues.map(e=>{
        const dest=p.skills.find(q=>q.id===e.to)!
        const f=drag?.id===e.to?drag.frame:e.wait*fps
        const actual=sequence?.casts.find(c=>c.skill.id===e.to)?.start
        const name=dest.name+' · '+seconds(f/fps)
        const running=actual!==undefined&&Math.abs(actual-f/fps)>.5/fps&&!drag
        const level=used.findIndex(row=>row.every(a=>Math.abs(a-f/last)>.13))
        const row=level<0?used.length:level
        ;(used[row]??=[]).push(f/last)
        const key='to:'+e.to
        return <button key={key} className="timedCue" aria-label={'调整'+dest.name+'的时间'} aria-pressed={selected===key}
          title={name+(running?'，实际开始于 '+seconds(actual!):'')+'，拖动改时间'}
          style={{left:left(f),top:26+row*23,transform:f>last*.84?'translateX(calc(-100% + 5px))':undefined}}
          onPointerDown={ev=>{
            if(ev.button!==0)return
            ev.currentTarget.setPointerCapture(ev.pointerId)
            pick(key);setDrag({id:e.to,frame:Math.round(e.wait*fps)});seek(e.wait)
          }}
          onPointerMove={ev=>{
            if(!ev.currentTarget.hasPointerCapture(ev.pointerId)||drag?.id!==e.to)return
            const frame=at(ev.clientX)
            setDrag({id:e.to,frame});seek(frame/fps)
          }}
          onPointerCancel={()=>setDrag(undefined)}
          onPointerUp={ev=>{
            if(!ev.currentTarget.hasPointerCapture(ev.pointerId))return
            const next=drag?.frame
            ev.currentTarget.releasePointerCapture(ev.pointerId)
            setDrag(undefined)
            if(next!=null&&next!==Math.round(e.wait*fps))move(e,next/fps)
          }}
          onClick={()=>pick(key)}
          onKeyDown={ev=>{
            if(ev.key!=='ArrowLeft'&&ev.key!=='ArrowRight')return
            ev.preventDefault()
            const next=Math.round(e.wait*fps)+(ev.key==='ArrowLeft'?-1:1)
            if(next>=0&&next<=fps*15)move(e,next/fps)
          }}><span>{dest.name}</span>{running?' · 等接招':''}</button>
      })}
      {used.length>1&&<div style={{height:23*(used.length-1)}}/>}
    </div>
    <div onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setInsert(undefined)}}
      onKeyDown={e=>{if(e.key==='Escape')setInsert(undefined)}}>
      <button className="addAtFrame" aria-expanded={insert!==undefined} disabled={p.skills.length>=16}
        onClick={()=>{seek(frame/fps);setInsert(insert===undefined?frame:undefined)}}><Plus/>在这帧加</button>
      {insert!==undefined&&<div className="cueMenu">
        <b>第 {insert} 帧 · {seconds(insert/fps)}</b>
        {Object.entries(choices).map(([k,v])=><button key={k} onClick={()=>{
          add(k,insert/fps);setInsert(undefined)
        }}>{v}</button>)}
      </div>}
    </div>
  </div>
}
