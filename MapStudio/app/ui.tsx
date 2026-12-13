import { useEffect, useRef, useState, type ReactNode, type ComponentProps } from 'react'
import { LoaderCircle, X, type LucideIcon } from 'lucide-react'
import { Thumbnails } from '../renderer/thumbnail.js'
import type { Workspace } from './workspace.js'

export type Props={w:Workspace}

export function Btn({icon:Icon,label,active,children,className='',...props}:ComponentProps<'button'>&{
  icon?:LucideIcon,label:string,active?:boolean,
}){
  return <button type="button" title={label} aria-label={label} aria-pressed={active}
    className={'btn '+(children?'':'square ')+(active?'active ':'')+className} {...props}>
    {Icon&&<Icon size={16} strokeWidth={1.8}/>}{children}
  </button>
}
export function Group({title,children,aside}:{title:string,children:ReactNode,aside?:ReactNode}){
  return <section className="group"><header>{title}{aside}</header>{children}</section>
}
export function FileButton({accept,choose,children,...props}:ComponentProps<typeof Btn>&{
  accept:string,choose:(file:File)=>void,
}){
  const input=useRef<HTMLInputElement>(null)
  return <><input ref={input} type="file" accept={accept} aria-label={props.label} hidden onChange={e=>{
    const file=e.target.files?.[0]
    if(file)choose(file)
    e.target.value=''
  }}/><Btn {...props} onClick={()=>input.current?.click()}>{children}</Btn></>
}

export function useBlob(blob?:Blob){
  const [src,setSrc]=useState('')
  useEffect(()=>{
    if(!blob){setSrc('');return}
    const u=URL.createObjectURL(blob)
    setSrc(u)
    return ()=>URL.revokeObjectURL(u)
  },[blob])
  return src||undefined
}
export function Photo({blob,...rest}:ComponentProps<'img'>&{blob?:Blob}){
  const src=useBlob(blob)
  return <img draggable={false} alt="" {...rest} src={src}/>
}
const photos=new Thumbnails()
export function Thumbnail({w,id,variant=0}:Props&{id:string,variant?:number}){
  const tile=useRef<HTMLSpanElement>(null)
  const [photo,show]=useState<{key:string,src?:string,error?:string}>()
  const source=w.site?.library.get(id)?.source,ready=!!source
  const key=JSON.stringify([source==='project'?w.site?.world.assets.find(a=>a.id===id)?.hash:id,
    variant,source==='procedural'?w.doc.sky.season:''])
  const {src,error}=photo?.key===key?photo:{}
  useEffect(()=>{
    if(!ready)return
    let active=true
    const observer=new IntersectionObserver(events=>{
      if(!events[0].isIntersecting)return
      observer.disconnect()
      photos.get(w.view,w.files,id,variant).then(src=>{if(active)show({key,src})},e=>{if(active)show({key,error:e.message})})
    })
    observer.observe(tile.current!)
    return ()=>{active=false;observer.disconnect()}
  },[id,variant,key,ready,w])
  return <span className="thumbnail" ref={tile}>{src?<img src={src} draggable={false} alt=""/>:error?<span title={error}>无法预览</span>:<LoaderCircle size={14} className="spinner"/>}</span>
}
export function Modal({title,close,children,wide=false}:{title:string,close:()=>void,children:ReactNode,wide?:boolean}){
  const root=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const d=root.current!;d.showModal();return ()=>d.close()},[])
  return <dialog ref={root} className={wide?'wide':''} onCancel={e=>{e.preventDefault();close()}}>
    <header><strong>{title}</strong><Btn icon={X} label="关闭窗口" onClick={close}/></header>
    {children}
  </dialog>
}
export function Field({name,children}:{name:string,children:ReactNode}){
  return <label className="field"><span>{name}</span>{children}</label>
}
export function Options({options,value,set,disabled,label}:{
  options:Record<string,string>,value:string,set:(v:any)=>void,disabled?:boolean,label?:string}){
  return <select aria-label={label} value={value} onChange={e=>set(e.target.value)} disabled={disabled}>
    {Object.entries(options).map(([key,label])=><option key={key} value={key}>{label}</option>)}
  </select>
}
export function NumberBox({value,set,step='any',min,max,unit,label}:{
  value:number,set:(n:number)=>void,step?:number|'any',min?:number,max?:number,unit?:string,label?:string}){
  const [draft,edit]=useState('')
  const [inUse,focus]=useState(false)
  return <span className="number"><input type="number" min={min} max={max} step={step} aria-label={label}
    value={inUse?draft:Number(value.toFixed(4))}
    onFocus={e=>{edit(e.target.value);focus(true)}} onBlur={()=>focus(false)}
    onChange={e=>{
      edit(e.target.value)
      const v=e.target.valueAsNumber
      if(Number.isFinite(v))set(v)
    }}/>{unit&&<small>{unit}</small>}</span>
}

export function Knob({name,value,set,min=0,max=1,step=.01,unit}:{name:string,value:number,set:(v:number)=>void,min?:number,max?:number,step?:number,unit?:string}){
  return <Field name={name}><span className="knob">
    <input type="range" min={min} max={max} step={step} value={value} onChange={e=>set(e.target.valueAsNumber)} aria-label={name}/>
    <NumberBox value={value} set={set} min={min} max={max} step={step} unit={unit} label={name+'值'}/>
  </span></Field>
}
export function Empty({icon:Icon,title,children}:{icon:LucideIcon,title:string,children?:ReactNode}){
  return <div className="empty"><Icon size={28} strokeWidth={1.35}/><strong>{title}</strong>{children&&<div>{children}</div>}</div>
}
