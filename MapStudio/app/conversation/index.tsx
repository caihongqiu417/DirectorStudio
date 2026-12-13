import {useEffect, useRef, useState, useSyncExternalStore, type ReactNode} from 'react'
import {ArrowUp, Check, Columns2, Sparkles, X} from 'lucide-react'
import type {Provider, Reference, Selection, World} from '../../sdk/index.js'
import {proposeTurn, type TurnResult} from '../../sdk/conversation/index.js'
import {imageCanvas} from '../files.js'
import {reason, type Workspace} from '../workspace.js'
import './dock.css'

type Props = {w:Workspace, provider:Provider, references?:Reference[], fallback?:ReactNode}
type Base = {world:World, revision:number, selection:Selection, board?:string}
type Draft = {turn:TurnResult, index:number, id:string, request:string}
type Memory = Base & {draft?:Draft, question?:Extract<TurnResult,{kind:'question'}>, pending?:string, decision?:'approved'|'discarded'}

// Only pass boards selected by the author. A host can supply observations from
// its own cache, including catalogue matches, without decoding the image again.
async function readRefs(w:Workspace, signal:AbortSignal, cached?:Reference[]){
  const refs:Reference[]=[]
  for(const board of w.session.world.boards.filter(b=>w.refs.has(b.id))){
    const hit=cached?.find(x=>x.board.id===board.id&&x.board.role===board.role)
    if(hit){refs.push({...hit,board});continue}
    const file=w.media.get(board.hash)
    if(!file)throw Error('找不到参考图「'+board.name+'」。')
    const canvas=await imageCanvas(file,960)
    signal.throwIfAborted()
    refs.push({board,image:canvas.toDataURL('image/jpeg',.92)})
  }
  return refs
}

/** Mount beside the viewport, once per Workspace. No transcript or media is
 * stored in the project. A different editor tool still owns its own review. */
export function ConversationDock({w,provider,references,fallback}:Props){
  useSyncExternalStore(w.subscribe,w.snapshot)
  const [memory,setMemory]=useState<Memory>()
  const [text,setText]=useState('')
  const active=useRef<AbortController|undefined>(undefined)
  useEffect(()=>()=>active.current?.abort(),[w])
  const session=w.session
  const current=(base:Base)=>w.session===session&&session.world===base.world&&session.revision===base.revision
  const state=memory&&current(memory)?memory:undefined
  const draft=state?.draft
  const owns=!!draft&&!state?.decision&&w.preview?.id===draft.id
  const question=state?.question
  const locked=!!w.busy||!w.site
  if(w.preview&&!owns)return fallback??null

  // Workspace.stage refuses to replace an active proposal. Discard only the
  // preview owned by this component, and verify the base again after repaint.
  async function present(base:Base,turn:TurnResult,index:number,request:string){
    if(!current(base)||w.busy)return
    if(w.preview){
      if(!owns||w.preview.id!==draft?.id)return
      await w.decide(false)
      if(w.warning||w.preview||!current(base))return
    }
    const candidate=turn.candidates[index]
    await w.stage(()=>{
      if(!current(base))throw Error('工程已经变化，请再预览一次。')
      return candidate.ops
    },candidate.summary,()=>{w.scope=undefined;w.roadCount=undefined})
    const proposal=w.session.preview
    if(proposal&&current(base)&&!w.warning){
      setMemory({...base,question:undefined,decision:undefined,draft:{turn,index,request,id:proposal.id}})
      return true
    }
  }
  async function decide(accept:boolean){
    if(!state||!draft||!owns||w.busy||w.preview?.id!==draft.id)return
    const shown=w.preview.world
    await w.decide(accept)
    if(w.session!==session||w.preview||session.world!==(accept?shown:state.world))return
    setMemory({...state,question:undefined,world:session.world,revision:session.revision,
      decision:accept?'approved':'discarded'})
    setText('')
  }
  async function submit(pointed=false){
    if(locked||active.current||w.preview&&!owns)return
    const request=pointed?'这个':text.trim()
    const label=pointed?state?.pending??request:request
    const base:Base=owns?state!:{world:session.world,revision:session.revision,
      selection:structuredClone(w.selection),board:w.selectedBoard}
    if(!request&&!base.selection.stroke)return
    const previous=question?{turn:question,index:0,status:'question' as const}
      :draft&&(owns||state?.decision)?{turn:draft.turn,index:draft.index,status:state?.decision??'preview' as const}:undefined
    const controller=active.current=new AbortController()
    const {signal}=controller
    const stamp=()=>JSON.stringify([w.selection,w.selectedBoard,[...w.refs],w.scope,w.roadCount,w.preview?.id])
    const before=stamp(),view=w.view.view()
    let result:TurnResult|undefined
    try{
      await w.run('构思中',async()=>{
        try{
          const refs=await readRefs(w,signal,references)
          const plans=refs.filter(r=>r.board.role==='plan')
          const planBoard=(plans.find(r=>r.board.id===base.board)??plans[0])?.board.id
          signal.throwIfAborted()
          result=await proposeTurn({world:base.world,view,selection:base.selection,request,refs,
            scope:w.scope,roadCount:w.roadCount,planBoard,previous},provider,signal)
        }catch(error){if(!signal.aborted)throw error}
      })
      if(signal.aborted||!current(base)||!result)return
      if(stamp()!==before)return w.warn('选择已变化，请再预览一次。')
      if(result.kind==='question'){
        setMemory({...base,question:result,pending:label})
      }else if(result.kind==='discard'){
        if(owns)await decide(false)
        else setMemory(undefined)
      }else if(!await present(base,result,0,label))return
      setText('')
    }catch(error){if(!signal.aborted)w.warn(reason(error))}
    finally{active.current=undefined;w.changed()}
  }
  const shown=owns?draft?.turn:undefined
  return <section className="zj-turn" aria-label="说说想法">
    {w.warning&&<div role="alert">{w.warning}</div>}
    {owns&&draft&&shown&&<div className="zj-review">
      <div className="zj-row"><strong>{w.compare?'原场景':'待确认'}</strong><span>{draft.request||'按笔迹修改'}</span>
        <button type="button" disabled={locked} onClick={w.compareVersion}><Columns2 size={14}/>{w.compare?'回到预览':'看原版'}</button></div>
      <div className="zj-options">{shown.candidates.map((item,i)=>
        <button key={i} type="button" aria-pressed={!w.compare&&draft.index===i} disabled={locked}
          onClick={()=>i===draft.index?w.compare&&w.compareVersion():present(state!,shown,i,draft.request)}>
          <b>{i+1}</b>{item.summary}</button>)}</div>
      {!!shown.assumptions.length&&<small>{shown.assumptions.join(' ')}</small>}
      <details><summary>依据和保留范围</summary>
        {[...shown.preserve.rules,...shown.evidence,...shown.candidates[draft.index].checks.notes]
          .map((line,i)=><div key={i}>{line}</div>)}
        {!!shown.preserve.ids.length&&<div>保留 {shown.preserve.ids.length} 件</div>}
      </details>
    </div>}
    {question&&<div role="status">
      <small>{state?.pending?'「'+state.pending+'」 · ':''}{question.ambiguities[0]}</small>
      <div className="zj-row">
        {question.question}
        <button type="button" disabled={locked} aria-label="取消追问"
          onClick={()=>setMemory(owns?{...state!,question:undefined}:undefined)}><X size={15}/></button>
      </div>
      {question.answer==='selection'&&!owns&&w.selection.ids.length===1&&!text.trim()&&
        <button type="button" disabled={locked} aria-label="用所选物件预览"
          onClick={()=>submit(true)}>用「{w.expanded?.name??w.selected?.name??'所选物件'}」预览</button>}
    </div>}
    <div className="zj-row">
      <Sparkles size={17}/>
      <input aria-label="场景指令" value={text} disabled={locked}
        placeholder={question?'补一句，或重新点选…':owns?'还想怎么改？':'说说想改哪里，也可以先圈一下…'}
        onChange={e=>setText(e.target.value)} onKeyDown={e=>{
          if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void submit()}
        }}/>
      {active.current&&w.busy==='构思中'
        ?<button type="button" onClick={()=>active.current?.abort()}>停止</button>
        :<button type="button" className={owns?'':'zj-primary'} disabled={locked||(!text.trim()&&!(owns?state?.selection:w.selection)?.stroke)}
          onClick={()=>submit()}><ArrowUp size={15}/>{owns?'追改':'预览'}</button>}
    </div>
    {owns&&<div className="zj-row zj-actions">
      <button type="button" disabled={locked} onClick={()=>decide(false)}><X size={15}/>放弃</button>
      <button type="button" className="zj-primary" disabled={locked||w.compare} onClick={()=>decide(true)}><Check size={15}/>确认写入</button>
    </div>}
  </section>
}
