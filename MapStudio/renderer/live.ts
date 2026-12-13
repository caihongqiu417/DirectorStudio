/** The monitor reads only the central 16:9 crop, before editor decorations.
 * One request per monitor may be in flight. New draws are skipped while the
 * worker runs. Reset the monitor on a project, camera mode or pass change. */
export type LiveTiming={inferMs:number,processMs:number,peakMiB:number,model:string,device:string,
  graph:boolean,startupMs:number,torch:string,cuda:string,frameMs:number}

type FrameSource={pass:'surface'|'block',revision:number}
type FrameStamp=FrameSource&{stream:string,index:number}
export async function liveFrame(source:HTMLCanvasElement,scaled:HTMLCanvasElement,steps:number,signal:AbortSignal,stamp?:FrameStamp){
  const started=performance.now()
  const width=512,height=288
  if(scaled.width!==width||scaled.height!==height){scaled.width=width;scaled.height=height}
  const k=Math.min(source.width/width,source.height/height)
  const sw=k*width,sh=k*height
  const ctx=scaled.getContext('2d',{alpha:false})!
  ctx.drawImage(source,(source.width-sw)/2,(source.height-sh)/2,sw,sh,0,0,width,height)
  const image=scaled.toDataURL('image/jpeg',.94).split(',')[1]
  const res=await fetch('/api/frame',{method:'POST',headers:{'Content-Type':'application/json'},
    signal,body:JSON.stringify({image,steps,...stamp})})
  if(res.status===429)return
  const data=await res.json()
  if(!res.ok)throw Error(data.error||'画面模型暂时不可用。')
  if(stamp&&data.index!==stamp.index)throw Error('试画帧序不符，请重新打开。')
  const {image:jpeg,...info}=data
  const response=Uint8Array.from(atob(jpeg),c=>c.charCodeAt(0))
  const bitmap=await createImageBitmap(new Blob([response],{type:'image/jpeg'}))
  if(signal.aborted){bitmap.close();return}
  return {bitmap,started,info:info as Omit<LiveTiming,'frameMs'>,jpeg,input:image}
}

export function liveMonitor(target:HTMLCanvasElement,steps:number,timing:(result:LiveTiming)=>void,error:(reason:string)=>void,sourceInfo?:FrameSource){
  const signal=new AbortController()
  const scaled=document.createElement('canvas'),ctx=target.getContext('2d',{alpha:false})!
  let pending=false,backoff=0
  const stream=sourceInfo&&crypto.randomUUID()
  let index=0
  async function request(source:HTMLCanvasElement){
    if(pending||signal.signal.aborted||performance.now()<backoff||document.hidden)return
    pending=true
    try{
      const stamp=sourceInfo&&stream?{...sourceInfo,stream,index}:undefined
      const result=await liveFrame(source,scaled,steps,signal.signal,stamp)
      if(!result){backoff=performance.now()+150;return}
      index++
      try{
        if(signal.signal.aborted)return
        ctx.drawImage(result.bitmap,0,0)
        timing({...result.info,frameMs:performance.now()-result.started})
      }finally{result.bitmap.close()}
    }catch(e){
      if(!signal.signal.aborted){
        signal.abort()
        error(e instanceof Error?e.message:'画面模型未能运行。')
      }
    }finally{pending=false}
  }
  return {request,close(){signal.abort();ctx.clearRect(0,0,target.width,target.height)}}
}
