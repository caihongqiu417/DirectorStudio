import { Viewport } from '../../renderer/viewport.js'
import { openProject } from '../../app/files.js'
import { walk,type XYZ,type View } from '../../sdk/index.js'
const canvas=document.querySelector('canvas')!
const empty=()=>{}
const v=new Viewport(canvas,{hit:empty,mark:empty,move:empty,place:empty,status:console.log,lens:empty})
v.paused=true
v.gl.setAnimationLoop(null)
const gl=v.gl.getContext(),diagnostics=gl.getExtension('WEBGL_debug_renderer_info')
const device=diagnostics&&gl.getParameter(diagnostics.UNMASKED_RENDERER_WEBGL)
if(!device?.toLowerCase().includes('swiftshader'))throw Error('只允许使用软件渲染。')
const jpeg=()=>canvas.toDataURL('image/jpeg',.965).split(',')[1]
const clock=2
Object.assign(window,{device,
  async show(file:string,film=false){
    const data=await (await fetch(file+'.zaojing')).blob()
    const {world,media}=await openProject(new File([data],file+'.zaojing'))
    v.film.target.samples=film?0:4
    v.gl.shadowMap.autoUpdate=true
    await v.show(world,media,world.nodes.length===0)
    if(film){
      for(const mesh of v.active!.water) {
        const mirror=mesh as typeof mesh & {getRenderTarget:()=>{setSize:(w:number,h:number)=>void}}
        mirror.getRenderTarget().setSize(400,250)
      }
      v.gl.shadowMap.autoUpdate=false
      v.gl.shadowMap.needsUpdate=true
    }
    return [world.title,v.active!.site.objects.length]
  },
  picture(index:number|View,pass:'beauty'|'block'='beauty'){
    const view=typeof index==='number'?v.active!.site.world.cameras[index].view:index
    v.renderAt(view,clock,pass)
    return jpeg()
  },
  stroll([x,z]:[number,number],heading:number,metresPerSecond:number,fps:number){
    const site=v.active!.site
    const ux=Math.cos(heading),uz=Math.sin(heading)
    let feet:XYZ=[x,site.ground.floor([x,z]),z],i=0
    Object.assign(window,{frame(){
      const t=i/fps
      if(i++)feet=walk(site,feet,ux*metresPerSecond/fps,uz*metresPerSecond/fps)
      const [a,y,b]=feet,h=y+1.67
      const turn=heading+.18*Math.sin(t*1.36)
      const view:View={eye:[a,h,b],target:[a+Math.cos(turn)*8,h+.52,b+Math.sin(turn)*8],fov:66,aspect:16/9}
      v.renderAt(view,t,'beauty')
      return {t,feet,view,jpg:jpeg()}
    }})
  }
})
