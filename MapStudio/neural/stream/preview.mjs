/** One instance per preview window. Call reset on project and shot changes,
 * including edits in preview which do not yet increment Session.revision. */
export function temporalPreview(target, endpoint='/api/frame'){
  const scaled=document.createElement('canvas')
  scaled.width=target.width=512
  scaled.height=target.height=288
  const src=scaled.getContext('2d',{alpha:false}), dst=target.getContext('2d',{alpha:false})
  let stream=crypto.randomUUID(),index=0,active
  function reset(){
    active?.abort()
    active=undefined
    stream=crypto.randomUUID()
    index=0
    dst.clearRect(0,0,512,288)
  }
  function encode(source){
    const scale=Math.min(source.width/512,source.height/288)
    const w=scale*512,h=scale*288
    src.drawImage(source,(source.width-w)/2,(source.height-h)/2,w,h,0,0,512,288)
    return scaled.toDataURL('image/jpeg',.94).split(',')[1]
  }
  async function request(source,pass,revision,first,calibrate=false){
    if(active)return
    if(!['block','surface'].includes(pass)||!Number.isSafeInteger(revision)||revision<0)
      throw Error('请指定白模或材质和当前版本。')
    if(first)reset()
    const task=active=new AbortController(),start=performance.now()
    try{
      const image=encode(source)
      const res=await fetch(endpoint,{method:'POST',signal:task.signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({image,steps:3,pass,revision,stream,index:index++,calibrate,first:first&&encode(first)})})
      if(res.status===429)return
      const data=await res.json()
      if(!res.ok)throw Error(data.error||'本地预览请求失败。')
      const {image:jpeg,...info}=data
      const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(jpeg):Uint8Array.from(atob(jpeg),c=>c.charCodeAt(0))
      const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}))
      try{
        if(task.signal.aborted)return
        dst.drawImage(bitmap,0,0)
        return {...info,frameMs:performance.now()-start}
      }finally{bitmap.close()}
    }catch(error){
      if(!task.signal.aborted)throw error
    }finally{
      if(active===task)active=undefined
    }
  }
  return {reset,request}
}
