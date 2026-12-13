/** A renderer can supply bytes, textures or another host image for block.
 * Top-left RGBA8 buffers are read-only for the lifetime of a submission.
 * depth = -viewZ in mm, ID = index in keys (both RGB24 low byte first).
 * normal encodes view-space XYZ in RGB. Matrices are column-major WebGL.
 * The provider receives no reference to the editable project or session. */
export interface SurfaceFrame {
  width:number
  height:number
  keys:(string|null)[]
  id:Uint8Array
  depth:Uint8Array
  normal:Uint8Array
  projection:number[]
  cameraToWorld:number[]
}
export type PreviewFrame<T>=Readonly<SurfaceFrame & {
  block:T
  revision:number
  seconds:number
}>
export type PreviewProvider<T,R>=(frame:PreviewFrame<T>,signal:AbortSignal)=>R|Promise<R>

/** A slow provider may ignore cancellation. Only the most recent request can
 * display a result. Call clear on document changes and when leaving preview. */
export class PreviewStream<T,R>{
  private active?:AbortController
  constructor(private provide:PreviewProvider<T,R>,private release?:(image:R)=>void){}
  clear(){
    this.active?.abort()
    this.active=undefined
  }
  async submit(frame:PreviewFrame<T>,display:(image:R)=>void){
    this.clear()
    const job=this.active=new AbortController()
    try{
      const result=await this.provide(frame,job.signal)
      if(job.signal.aborted){this.release?.(result);return false}
      display(result)
      return true
    }catch(error){
      if(job.signal.aborted)return false
      throw error
    }finally{
      if(this.active===job)this.active=undefined
    }
  }
}
