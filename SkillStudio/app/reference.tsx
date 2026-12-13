import {useEffect,useRef,useState,type MouseEvent} from 'react'
import {X} from 'lucide-react'
import type {Skill} from '../sdk/model.js'

export type Pins=Partial<Pick<Skill,'color'|'accent'|'release'|'count'>>
export function Reference({file,pins,fps,close}:{file:File;pins:Pins;fps:number;close:(p?:Pins)=>void}){
  const dialog=useRef<HTMLDialogElement>(null),video=useRef<HTMLVideoElement>(null)
  const [source,url]=useState(''),[duration,length]=useState(0),[t,seek]=useState(0)
  const [values,update]=useState(pins),[target,pick]=useState<'color'|'accent'>('color')
  const frame=Math.round(t*fps)
  useEffect(()=>{
    const u=URL.createObjectURL(file);url(u);dialog.current!.showModal()
    return ()=>URL.revokeObjectURL(u)
  },[file])
  function sample(e:MouseEvent<HTMLVideoElement|HTMLImageElement>){
    const media=e.currentTarget,r=media.getBoundingClientRect()
    const {width:w,height:h}=media instanceof HTMLVideoElement?{width:media.videoWidth,height:media.videoHeight}:{width:media.naturalWidth,height:media.naturalHeight}
    if(!w||!h)return
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=1
    const ctx=canvas.getContext('2d')!
    const sx=Math.max(0,Math.min(w-1,Math.floor((e.clientX-r.left)*w/r.width)))
    const sy=Math.max(0,Math.min(h-1,Math.floor((e.clientY-r.top)*h/r.height)))
    ctx.drawImage(media,sx,sy,1,1,0,0,1,1)
    const hex=Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3),v=>v.toString(16).padStart(2,'0')).join('')
    update({...values,[target]:'#'+hex})
  }
  const to=(i:number)=>{
    const sec=Math.min(Math.max(0,i/fps),Math.max(0,duration-.001))
    seek(sec);if(video.current)video.current.currentTime=sec
  }
  return <dialog className="reference" ref={dialog} onCancel={()=>close()} aria-label="对照参考">
    <div className="row split"><h2>从参考中指定细节</h2><button className="icon" aria-label="关闭参考" onClick={()=>close()}><X/></button></div>
    <small>选择「主色」或「边缘色」，再点击画面取色。已指定的数值优先于模型建议。</small>
    {source&&(file.type.startsWith('video/')?<video muted preload="auto" src={source} onClick={sample} ref={video}
      onLoadedMetadata={e=>length(e.currentTarget.duration)}/>:<img alt="参考原图" src={source} onClick={sample}/>)}
    {duration>0&&<>
      <input type="range" aria-label="参考时刻" value={frame} min={0} max={Math.ceil(duration*fps)-1} onChange={e=>to(Number(e.target.value))}/>
      <div className="row"><button onClick={()=>to(frame-1)}>前一帧</button><button onClick={()=>to(frame+1)}>后一帧</button>
        <small className="grow">按作品 {fps} fps · 第 {frame} 帧 · {t.toFixed(2)} 秒</small>
        <button disabled={t<.25||t>2.5} onClick={()=>update({...values,release:t})}>设为出手{values.release?' · '+values.release.toFixed(2)+' 秒':''}</button></div>
      <small>从视频开头计时，可设置 0.25 到 2.5 秒之间的出手点。</small>
    </>}
    <div className="row">{(['color','accent'] as const).map(k=><button key={k} aria-pressed={target===k} onClick={()=>pick(k)}>
      <i style={{background:values[k]??'transparent'}}/>{k==='color'?'主色':'边缘色'} {values[k]}</button>)}
      <span className="grow"/><label>数量 <select aria-label="参考数量" value={values.count??''} onChange={e=>update({...values,count:Number(e.target.value)||undefined})}>
        <option value="">自动</option>{Array.from({length:32},(_,i)=><option key={i+1}>{i+1}</option>)}</select></label></div>
    <div className="row split"><button className="quiet" onClick={()=>update({})}>全部清除</button>
      <button className="primary" onClick={()=>close(Object.fromEntries(Object.entries(values).filter(([,v])=>v!==undefined)))}>用于下次生成</button></div>
  </dialog>
}
