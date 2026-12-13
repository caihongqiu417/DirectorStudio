/** One private display per viewport. No scene operations or frame backlog.
 * The source must be an opaque canvas/image/video. Clip centrally, like stream. */
export function fastPreview(target, {codec='jpeg', endpoint='/preview',mapOnly=false}={}){
  if(!['jpeg','rgba','blob'].includes(codec))throw Error('未知画面格式')
  const raw=codec==='rgba', W=512,H=288
  const asyncJPEG=codec==='blob'
  const copy=asyncJPEG?new OffscreenCanvas(W,H):document.createElement('canvas')
  copy.width=target.width=W
  copy.height=target.height=H
  const src=copy.getContext('2d',{alpha:false,willReadFrequently:true})
  const dst=target.getContext('2d',{alpha:false,willReadFrequently:true})
  const time=()=>performance.now()
  let stream=crypto.randomUUID(), index=0, active, version
  function reset(){
    active?.abort()
    active=undefined
    version=undefined
    stream=crypto.randomUUID()
    index=0
    dst.clearRect(0,0,W,H)
  }
  function capture(source){
    const scale=Math.min(source.width/W,source.height/H)
    const w=scale*W,h=scale*H
    if(!scale)throw Error('输入画布为空')
    src.drawImage(source,(source.width-w)/2,(source.height-h)/2,w,h,0,0,W,H)
    if(raw)return src.getImageData(0,0,W,H).data
    if(asyncJPEG)return copy.convertToBlob({type:'image/jpeg',quality:.94})
    const data=copy.toDataURL('image/jpeg',.94).split(',')[1]
    return Uint8Array.fromBase64?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),s=>s.charCodeAt(0))
  }
  async function request(source,pass,revision,first,calibrate=false){
    if(!['surface','block'].includes(pass)||!Number.isSafeInteger(revision)||revision<0)
      throw Error('请指定输入层和当前显示版本')
    const key=pass+'-'+revision
    if(first||(version!==undefined&&key!==version))reset()
    if(active)return
    version=key
    const ctl=active=new AbortController(), start=time()
    const timeout=setTimeout(()=>ctl.abort(new Error('预览超时')),15000)
    try{
      // Capture both sources in this draw call, before the viewport changes.
      let image=capture(source),ref=first&&capture(first)
      if(asyncJPEG){
        ;[image,ref]=await Promise.all([image,ref])
        if(ctl.signal.aborted)return
      }
      const body=first?new Blob([image,ref]):image
      const meta={stream,index:index++,pass,revision,bytes:image.size??image.byteLength,
        codec:raw?'rgba':'jpeg',calibrate}
      if(mapOnly&&first&&calibrate)meta.mapOnly=true
      const sent=time()
      const res=await fetch(endpoint,{method:'POST',signal:ctl.signal,body,
        headers:{'Content-Type':'application/octet-stream','X-Frame':JSON.stringify(meta)}})
      if(res.status===429)return
      if(!res.ok)throw Error(await res.text()||'预览失败')
      const buffer=await res.arrayBuffer(), received=time()
      const info=JSON.parse(res.headers.get('X-Frame'))
      if(info.index!==meta.index)throw Error('返回帧错位')
      if(meta.mapOnly&&info.shotMap){
        if(ctl.signal.aborted)return
      }else if(raw){
        if(ctl.signal.aborted)return
        dst.putImageData(new ImageData(new Uint8ClampedArray(buffer),W,H),0,0)
      }else{
        const bmp=await createImageBitmap(new Blob([buffer],{type:'image/jpeg'}))
        try{
          if(ctl.signal.aborted)return
          dst.drawImage(bmp,0,0)
        }finally{bmp.close()}
      }
      return {...info,readMs:sent-start,wireMs:received-sent-info.processMs,showMs:time()-received,
        frameMs:time()-start,inputBytes:body.size??body.byteLength,outputBytes:buffer.byteLength}
    }catch(error){
      if(active===ctl)throw ctl.signal.reason??error
    }finally{
      clearTimeout(timeout)
      if(active===ctl)active=undefined
    }
  }
  return {reset,request}
}
