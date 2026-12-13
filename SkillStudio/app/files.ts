import {projectSchema,type Project} from '../sdk/document.js'
import {exportPack,readPack} from '../sdk/pack.js'
import {importSketch} from '../sdk/legacySketch.js'

export function download(name:string,data:BlobPart){
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([data]));link.download=name;link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
export function save(p:Project){
  download((p.skills[0]?.name||'新工程')+'.skillproject',JSON.stringify(projectSchema.parse(p),null,2))
}
export async function pack(p:Project){
  const project=projectSchema.parse(p)
  if(!project.skills.length)throw Error('请先创建技能')
  const res=await fetch('./runtime.wasm')
  if(!res.ok)throw Error('找不到技能内核')
  const bytes=await exportPack(project,new Uint8Array(await res.arrayBuffer()))
  download(project.skills[0].name+'.skillpack',bytes)
}
export async function openProject(file:File,converted?:(notice:string)=>void){
  if(/\.skillpack$/i.test(file.name)){
    if(file.size>11_000_000)throw Error('技能包过大')
    return (await readPack(new Uint8Array(await file.arrayBuffer()))).project
  }
  if(file.size>8000000)throw Error('技能工程文件过大')
  try{
    const raw=await file.text()
    const sketch=importSketch(raw)
    if(sketch){converted?.(sketch.notice);return sketch.project}
    return projectSchema.parse(JSON.parse(raw))
  }
  catch{throw Error('文件格式或参数不匹配，当前工程已保留')}
}
export async function reference(file:File){
  const url=URL.createObjectURL(file)
  try{
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!
    function capture(media:HTMLImageElement|HTMLVideoElement,w:number,h:number){
      const k=Math.min(1,840/Math.max(w,h))
      canvas.width=Math.max(1,w*k);canvas.height=Math.max(1,h*k)
      ctx.drawImage(media,0,0,canvas.width,canvas.height)
      return canvas.toDataURL('image/jpeg',.87)
    }
    if(file.type.startsWith('image/')){
      const img=new Image();img.src=url;await img.decode()
      return [capture(img,img.naturalWidth,img.naturalHeight)]
    }
    const v=document.createElement('video');v.muted=true;v.preload='auto'
    const wait=(type:string)=>new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('读取视频超时')),15000)
      v.addEventListener(type,()=>{clearTimeout(timer);resolve()},{once:true})
      v.onerror=()=>{clearTimeout(timer);reject(Error('视频无法解码'))}
    })
    const loaded=wait('loadedmetadata');v.src=url;await loaded
    if(!Number.isFinite(v.duration)||v.duration<=0)throw Error('无法确定视频时长')
    const frames=[]
    for(let i=0;i<5;i++){
      const ready=wait('seeked');v.currentTime=(i+.5)*v.duration/5;await ready
      frames.push(capture(v,v.videoWidth,v.videoHeight))
    }
    return frames
  }finally{URL.revokeObjectURL(url)}
}
