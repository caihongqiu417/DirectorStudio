import React,{useLayoutEffect,useRef,useState} from 'react'
import {ImageUp,X} from 'lucide-react'
import {readSketch} from '../contrib/brush/sketch.js'
import './sketch.css'

type Point={x:number;y:number}
type Stroke={points:Point[]}
type Size={width:number;height:number}
type Props={enabled:boolean;onStroke:(stroke:Stroke)=>void;reset:number;strokes:Stroke[]}
type Pen={id:number;points:Point[];threshold:number;box:DOMRect}
const clamp=(x:number)=>Math.max(0,Math.min(1,x))
const gap=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)

// Measure distance in screen pixels before normalizing. A circle or diagonal
// should have the same sampling density on a widescreen and a tall viewport.
function sample(points:Point[],size:Size,threshold=0):Stroke{
  const relative=(p:Point)=>({x:clamp(p.x/size.width),y:clamp(p.y/size.height)})
  const first=points[0]
  if(points.every(p=>gap(p,first)<=threshold))return {points:[relative(first)]}
  const lengths=[0]
  for(let i=1;i<points.length;i++)lengths.push(lengths[i-1]+gap(points[i-1],points[i]))
  const length=lengths.at(-1)!
  const count=Math.min(128,Math.max(8,Math.ceil(length/5)+1))
  const result=[relative(first)]
  let j=1
  for(let i=1;i<count-1;i++){
    const at=length*i/(count-1)
    while(j<points.length-1&&lengths[j]<at)j++
    const a=points[j-1],b=points[j],u=(at-lengths[j-1])/(lengths[j]-lengths[j-1]||1)
    result.push(relative({x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u}))
  }
  result.push(relative(points.at(-1)!))
  return {points:result}
}

function fit(outline:Awaited<ReturnType<typeof readSketch>>,size:Size):Stroke{
  const xs=outline.map(p=>p[0]),ys=outline.map(p=>p[1])
  const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y
  if(!(w>0&&h>0&&size.width>0&&size.height>0))throw Error('没有找到清晰的轮廓，请换一张草图。')
  const scale=Math.min(.72*size.width/w,.62*size.height/h)
  const points=outline.map(([a,b])=>({
    x:size.width*.5+(a-x-w/2)*scale,y:size.height*.53+(b-y-h/2)*scale,
  }))
  points.push(points[0])
  return sample(points,size)
}

function Ink({points}:{points:Point[]}){
  if(!points.length)return null
  const first=points[0],last=points.at(-1)!
  if(points.length===1)return <g transform={'translate('+first.x+' '+first.y+')'}>
    <circle r="8" fill="#102634aa" stroke="currentColor" strokeWidth="2"/>
    <circle r="2.4" fill="currentColor"/>
  </g>
  let path='M'+first.x+' '+first.y
  for(let i=1;i<points.length-1;i++){
    const p=points[i],q=points[i+1]
    path+='Q'+p.x+' '+p.y+' '+(p.x+q.x)*.5+' '+(p.y+q.y)*.5
  }
  path+='L'+last.x+' '+last.y
  return <g fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} stroke="#071828a8" strokeWidth="5.5"/>
    <path d={path} stroke="currentColor" strokeWidth="2.6"/>
    <circle cx={first.x} cy={first.y} r="3.3" fill="currentColor"/>
  </g>
}

function Drawing({strokes,onStroke}:Pick<Props,'strokes'|'onStroke'>){
  const surface=useRef<SVGSVGElement>(null),input=useRef<HTMLInputElement>(null)
  const pen=useRef<Pen|null>(null),serial=useRef(0),frame=useRef(0)
  const [size,resize]=useState<Size>({width:1,height:1})
  const [live,preview]=useState<Point[]>([])
  const [busy,loading]=useState(false),[message,tell]=useState('')
  function stop(){
    const current=pen.current,svg=surface.current
    pen.current=null
    if(current&&svg?.hasPointerCapture(current.id))svg.releasePointerCapture(current.id)
    cancelAnimationFrame(frame.current)
    frame.current=0
    preview([])
  }
  useLayoutEffect(()=>{
    const svg=surface.current!
    const measure=()=>{
      const rect=svg.getBoundingClientRect()
      const box=pen.current?.box
      if(box&&(rect.width!==box.width||rect.height!==box.height))stop()
      resize({width:rect.width,height:rect.height})
    }
    const observer=new ResizeObserver(measure)
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&pen.current)stop()}
    measure();observer.observe(svg)
    window.addEventListener('keydown',escape)
    return ()=>{
      serial.current++
      observer.disconnect()
      window.removeEventListener('keydown',escape)
      cancelAnimationFrame(frame.current)
    }
  },[])

  function append(p:Pen,event:PointerEvent,final=false){
    const {box,points}=p
    const point={
      x:Math.max(0,Math.min(box.width,event.clientX-box.left)),
      y:Math.max(0,Math.min(box.height,event.clientY-box.top)),
    }
    if(points.length&&gap(points.at(-1)!,point)<(final?.01:1.6))return
    // Bound the transient buffer even if the pen stays down for a long time.
    if(points.length>=2048)p.points=points.filter((_,i)=>i%2===0)
    p.points.push(point)
  }
  function down(e:React.PointerEvent<SVGSVGElement>){
    if(!e.isPrimary||e.button!==0||pen.current)return
    const box=e.currentTarget.getBoundingClientRect()
    if(!box.width||!box.height)return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    serial.current++;loading(false);tell('')
    const p:Pen={id:e.pointerId,points:[],box,threshold:e.pointerType==='touch'?6:3}
    pen.current=p
    append(p,e.nativeEvent)
    preview(p.points.slice())
  }
  function move(e:React.PointerEvent<SVGSVGElement>){
    const p=pen.current
    if(!p||p.id!==e.pointerId)return
    for(const sample of e.nativeEvent.getCoalescedEvents?.()??[])append(p,sample)
    append(p,e.nativeEvent)
    if(!frame.current)frame.current=requestAnimationFrame(()=>{
      frame.current=0
      if(p===pen.current)preview(p.points.slice())
    })
  }
  function up(e:React.PointerEvent<SVGSVGElement>){
    const p=pen.current
    if(!p||p.id!==e.pointerId)return
    append(p,e.nativeEvent,true)
    stop()
    onStroke(sample(p.points,p.box,p.threshold))
  }
  function cancel(e:React.PointerEvent<SVGSVGElement>){if(pen.current?.id===e.pointerId)stop()}
  async function importFile(e:React.ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0]
    e.target.value=''
    if(!file)return
    stop();tell('');loading(true)
    const ticket=++serial.current
    try{
      const outline=await readSketch(file)
      if(ticket!==serial.current||!surface.current)return
      onStroke(fit(outline,surface.current.getBoundingClientRect()))
    }catch(err){
      if(ticket===serial.current)tell(err instanceof Error&&!(err instanceof DOMException)?err.message:
        '这张图片打不开，请换一张 PNG、JPEG 或 WebP 草图。')
    }finally{if(ticket===serial.current)loading(false)}
  }
  return <div className="studioSketch">
    <svg ref={surface} className="studioSketchSurface" aria-label="在试验场画线或画圈"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
      onLostPointerCapture={cancel} onContextMenu={e=>e.preventDefault()}>
      {strokes.map(({points},i)=><Ink key={i} points={points.map(p=>({x:p.x*size.width,y:p.y*size.height}))}/>)}
      <g className="studioSketchLive"><Ink points={live}/></g>
    </svg>
    <div className="studioSketchTools">
      <span>圈出范围，描出轮廓</span>
      <button type="button" onClick={()=>input.current?.click()} disabled={busy} title="选择一张浅色底、单个轮廓的草图">
        <ImageUp/>{busy?'提取中…':'导入草图'}
      </button>
      <input hidden type="file" aria-label="选择草图文件" ref={input} accept="image/png,image/jpeg,image/webp" onChange={importFile}/>
      {message&&<div className="studioSketchError" role="status">
        {message}<button type="button" aria-label="关闭草图提示" onClick={()=>tell('')}><X/></button>
      </div>}
    </div>
  </div>
}

/** A tap emits one normalized point. Dragged and imported paths emit 8–128.
 * A new reset number invalidates pointer capture and unfinished image reads. */
export function Sketch({enabled,onStroke,reset,strokes}:Props){
  return enabled?<Drawing key={reset} onStroke={onStroke} strokes={strokes}/>:null
}
