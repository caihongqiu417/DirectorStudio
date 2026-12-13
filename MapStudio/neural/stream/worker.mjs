import {VideoWorker} from '../../server/video.mjs'
import {existsSync} from 'node:fs'
import {resolve, join} from 'node:path'
import {fileURLToPath} from 'node:url'

const jpg=value=>typeof value==='string'&&value.startsWith('/9j/')&&value.length<=512*1024
const counter=value=>Number.isSafeInteger(value)&&value>=0

/** Same active/frame/close interface and child protocol. One stream per view.
 * A legacy {image,steps} request gets an isolated frame. No implicit sharing. */
export class TemporalWorker extends VideoWorker {
  constructor(home,python='python',fallback='surface'){
    super('',null)
    this.home=resolve(home)
    this.python=python
    this.script=fileURLToPath(new URL('./worker.py',import.meta.url))
    this.enabled=['block','surface'].every(k=>existsSync(join(this.home,k+'.json')))
    this.fallback=fallback
  }
  async frame(data,signal){
    signal.throwIfAborted()
    if(!this.enabled)throw Error('未找到两套本地权重。')
    if(this.active)throw Error('上一帧仍在处理。')
    const {image,steps,first,stream='',index=0,revision=0,pass=this.fallback}=data
    if(!jpg(image)||![2,3,4].includes(steps)||!['block','surface'].includes(pass)||
       typeof stream!=='string'||stream.length>80||!counter(index)||!counter(revision)||
       (first!==undefined&&!jpg(first)))throw Error('预览请求格式有误。')
    // The inherited launcher uses -I, so pass a Python environment with
    // NumPy/OpenCV installed inside that environment.
    if(!this.child)this.launch()
    clearTimeout(this.timer)
    const abort=()=>this.close()
    signal.addEventListener('abort',abort,{once:true})
    try{
      const result=await new Promise((resolve,reject)=>{
        this.active={resolve,reject}
        this.timer=setTimeout(()=>this.close(),30000)
        this.child.stdin.write(JSON.stringify({image,steps,first,stream,index,revision,pass,
          calibrate:data.calibrate===true,reset:!stream||data.reset===true})+'\n')
      })
      if(result.index!==index){this.close();throw Error('帧序错位。')}
      signal.throwIfAborted()
      return result
    }finally{
      signal.removeEventListener('abort',abort)
    }
  }
}
