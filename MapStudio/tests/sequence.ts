import { Viewport } from '../renderer/viewport.js'
import { openProject } from '../app/files.js'
import { appearancePreview } from '../renderer/preview.js'
import { liveFrame } from '../renderer/live.js'
import { PreviewStream, Session } from '../sdk/index.js'
import type { View } from '../sdk/model.js'
import './bench.css'

// Dedicated dev entry. Never reads IndexedDB and never mutates an open tab.
const canvas=document.createElement('canvas')
document.body.replaceChildren(canvas)
const v=new Viewport(canvas,{lens(){},hit(){},move(){},place(){},mark(){},status(){}})
v.paused=true
const png=(canvas:HTMLCanvasElement)=>canvas.toDataURL().split(',')[1]
const out=document.createElement('canvas')
let source:Awaited<ReturnType<typeof openProject>>
const ctx=out.getContext('2d')!
function plane(bytes:Uint8Array){
  out.width=canvas.width;out.height=canvas.height
  ctx.putImageData(new ImageData(new Uint8ClampedArray(bytes),out.width,out.height),0,0)
  return png(out)
}
async function load(data:string){
  const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
  const project=await openProject(new File([bytes],'record.zaojing'))
  source=project
  await v.show(project.world,project.media)
  return {id:project.world.id,cameras:project.world.cameras}
}
function frame({view,time}:{view:View,time:number}){
  const capture=(pass:'block'|'surface'|'beauty')=>{
    v.renderAt(view,time,pass)
    return png(canvas)
  }
  const block=capture('block'), surface=capture('surface'), beauty=capture('beauty')
  const {projection,cameraToWorld,keys,width,height,id,normal,depth}=v.measure()
  return {camera:{time,view,projection,cameraToWorld,width,height},keys,
    planes:{block,surface,beauty,id:plane(id),normal:plane(normal),depth:plane(depth)}}
}
type Take={view:View,time:number}
async function realtime(data:unknown,track:Take[],reuse=true,repeats=2){
  const now=()=>performance.now(),begin=now()
  const provider=appearancePreview(data),gl=provider.gl
  const channel=new PreviewStream<HTMLCanvasElement,HTMLCanvasElement>(provider.predict)
  const ext=gl.getExtension('WEBGL_debug_renderer_info')
  const gpu=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)
  const output=provider.canvas
  output.style.cssText='position:absolute;inset:0;pointer-events:none'
  document.body.appendChild(output)
  const tick=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
  async function render(t:Take,revision=0){
    const start=now()
    v.renderAt(t.view,t.time,'block')
    const planes=v.measure(undefined,reuse)
    const split=now()
    await channel.submit({...planes,revision,seconds:t.time,block:canvas},()=>provider.synchronize())
    const end=now()
    return {planes,timing:{start,sourceMs:split-start,inferMs:end-split,totalMs:end-start,end}}
  }
  try{
    const first=await render(track[0])
    const firstMs=now()-begin
    const timings=[]
    for(let round=0;round<repeats;round++)for(const t of track){
      await tick()
      timings.push((await render(t)).timing)
    }
    const fps=(timings.length-1)*1000/(timings.at(-1)!.end-timings[0].end)
    const probe=track[Math.floor(track.length/3)]
    const previous=await render(probe)
    const compare={gpu:png(output),input:png(canvas)}
    // Edit an unlocked prop on a detached session. Pick the most visible
    // eligible object at this camera so the response can actually be seen.
    const a=previous.planes
    const counts=new Map<string,number>()
    for(let i=0;i<a.id.length;i+=4){
      const key=a.keys[a.id[i]+256*a.id[i+1]+65536*a.id[i+2]]
      if(key)counts.set(key,(counts.get(key)??0)+1)
    }
    const choices=source.world.nodes.filter(n=>!n.locked&&n.body.kind==='prop'&&counts.has(n.id))
    const prop=choices.sort((l,r)=>counts.get(r.id)!-counts.get(l.id)!)[0]
    if(!prop)throw Error('相机中没有可见且未锁定的独立道具。')
    const session=new Session(source.world),started=now()
    const preview=session.propose([{op:'delete',id:prop.id}])
    await v.show(preview.world,source.media)
    const changed=await render(probe,1)
    const editMs=now()-started
    const after=png(output)
    session.discard(preview.id)
    await v.show(source.world,source.media)
    const restored=await render(probe,2)
    const same=(left:Uint8Array,right:Uint8Array)=>left.every((x,i)=>x===right[i])
    return {gpu,firstMs,fps,first:first.timing,timings,
      edit:{id:prop.id,visiblePixels:counts.get(prop.id),editMs,changed:after!==compare.gpu,
        restored:png(output)===compare.gpu,stableIDs:same(a.id,restored.planes.id),
        stableDepth:same(a.depth,restored.planes.depth),revision:session.revision},
      pngs:{...compare,after,restored:png(output)}}
  }finally{channel.clear();provider.dispose()}
}
Object.assign(window,{sequence:{load,frame,realtime,liveFrame,viewport:v}})
