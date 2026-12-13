import React,{useEffect,useRef,useState} from 'react'
import {FolderOpen,X} from 'lucide-react'
import type {Project} from '../sdk/document.js'
import type {GraphEdge} from '../sdk/graph.js'
import {borrowSkill} from '../sdk/reuse.js'
import {graphOf} from '../sdk/board.js'
import {prepare} from './attachments.js'
import {openProject} from './files.js'

type Props={p:Project,from:string,when:GraphEdge['when'],wait?:number,update:(fn:()=>Project)=>void}
export function BorrowSkill({p,from,when,wait,update}:Props){
  const dialog=useRef<HTMLDialogElement>(null)
  const file=useRef<HTMLInputElement>(null)
  const [origin,setOrigin]=useState<{name:string,doc:Project}>()
  const [entry,setEntry]=useState('')
  const [branch,setBranch]=useState(false)
  const [busy,setBusy]=useState(false)
  const [issue,warn]=useState('')
  const token=useRef(0)
  useEffect(()=>()=>{token.current++},[p,from,when])
  const canBranch=origin&&graphOf(origin.doc).edges.some(e=>e.from===entry)
  async function load(f:File){
    const job=++token.current
    warn('');setBusy(true)
    try{
      const src=await openProject(f)
      if(job!==token.current)return
      graphOf(src)
      if(!src.skills.length)throw Error('这个作品里还没有技能。')
      setOrigin({name:f.name,doc:src})
      setEntry(src.previewEntry??src.skills[0].id)
      setBranch(false)
    }catch(e){if(job===token.current)warn((e as Error).message)}
    finally{if(job===token.current)setBusy(false)}
  }
  async function preview(){
    if(!origin)return
    const job=++token.current
    setBusy(true);warn('')
    try{
      const {project}=borrowSkill(p,{from,when,wait},origin.doc,entry,{branch:branch&&canBranch})
      await prepare(project)
      if(job!==token.current)return
      dialog.current?.close()
      update(()=>project)
    }catch(e){if(job===token.current)warn((e as Error).message)}
    finally{if(job===token.current)setBusy(false)}
  }
  function close(){
    token.current++
    setBusy(false);setOrigin(undefined);warn('');dialog.current?.close()
  }
  return <>
    <button className="borrowButton" onClick={()=>dialog.current?.showModal()}><FolderOpen/>借用其他作品</button>
    <dialog ref={dialog} className="borrowDialog" onCancel={close} aria-label="借用其他作品">
      <div className="borrowHeading"><b>从其他作品借一招</b><button aria-label="关闭借用" onClick={close}><X/></button></div>
      <p>保留这里的角色和场景。借来的招式可以单独修改，原作品不受影响。</p>
      <input ref={file} type="file" aria-label="选择来源工程" hidden accept=".skillproject,.skillpack" onChange={e=>{
        const f=e.currentTarget.files?.[0];e.currentTarget.value=''
        if(f){setOrigin(undefined);void load(f)}
      }}/>
      <button disabled={busy} onClick={()=>file.current?.click()}><FolderOpen/>{origin?.name??'打开技能工程或技能包'}</button>
      {origin&&<>
        <label>借哪一招<select aria-label="借哪一招" value={entry} disabled={busy} onChange={e=>{setEntry(e.target.value);warn('')}}>
          {origin.doc.skills.map((q,i)=><option key={q.id} value={q.id}>{i+1} · {q.name}</option>)}
        </select></label>
        <label><input type="checkbox" checked={!!canBranch&&branch} disabled={!canBranch||busy}
          onChange={e=>setBranch(e.target.checked)}/>连同这招后面的分支一起借</label>
      </>}
      {issue&&<p role="alert">{issue}</p>}
      <div className="borrowActions"><button onClick={close}>取消</button>
        <button className="primary" disabled={!origin||busy} onClick={()=>void preview()}>{busy?'读取中…':'接上试试'}</button></div>
    </dialog>
  </>
}
