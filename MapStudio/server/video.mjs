import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {resolve,join} from 'node:path'
import {existsSync} from 'node:fs'

/** Optional, local-only sidecar. There is no frame queue. A new camera
 * frame is requested only after the last result has been displayed. */
export class VideoWorker {
  constructor(root,home=process.env.ZAOJING_VIDEO_HOME){
    this.script=join(root,'tools','live_preview.py')
    if(!home)return
    this.home=resolve(home)
    this.python=process.env.ZAOJING_VIDEO_PYTHON||join(this.home,'env',process.platform==='win32'?'Scripts/python.exe':'bin/python')
    this.enabled=[this.script,this.python,join(this.home,'sd-turbo/unet/diffusion_pytorch_model.fp16.safetensors'),
      join(this.home,'sd-turbo/text_encoder/model.fp16.safetensors'),join(this.home,'taesd/diffusion_pytorch_model.safetensors')].every(p=>existsSync(p))
  }
  launch(){
    const child=this.child=spawn(this.python,['-I','-u',this.script,this.home],{windowsHide:true,stdio:['pipe','pipe','pipe']})
    let diagnostic=''
    child.stderr.on('data',s=>{diagnostic=(diagnostic+s).slice(-1200)})
    const fail=()=>{
      if(this.child!==child)return
      console.error('本地画面模型停止',diagnostic)
      this.close()
    }
    child.on('error',fail)
    child.on('exit',fail)
    child.stdin.on('error',fail)
    createInterface({input:child.stdout}).on('line',line=>{
      if(this.child!==child||!this.active)return
      try{
        const result=JSON.parse(line)
        if(result.error||!result.image)throw Error('无法生成这一帧，请检查显存和模型文件。')
        this.active.resolve(result)
      }catch(e){this.active.reject(e)}
      this.active=null
      clearTimeout(this.timer)
      // Release GPU memory even if the browser disappears unexpectedly.
      this.timer=setTimeout(()=>this.close(),30000)
      this.timer.unref()
    })
  }
  frame({image,steps},signal){
    signal.throwIfAborted()
    if(!this.enabled)throw Error('本机画面模型未启用。')
    if(this.active)throw Error('上一帧仍在生成。')
    if(![2,3,4].includes(steps)||typeof image!=='string'||!image.startsWith('/9j/')||image.length>512*1024)
      throw Error('预览帧格式无效。')
    if(!this.child)this.launch()
    clearTimeout(this.timer)
    return new Promise((resolve,reject)=>{
      this.active={resolve,reject}
      this.timer=setTimeout(()=>this.close(),120000)
      this.child.stdin.write(JSON.stringify({image,steps})+'\n')
    })
  }
  close(){
    clearTimeout(this.timer)
    this.active?.reject(Error('画面模型未能运行，请检查本机配置。'))
    this.active=null
    const child=this.child
    this.child=null
    child?.kill()
  }
}
