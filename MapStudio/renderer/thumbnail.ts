import * as T from 'three'
import type { Media } from './library.js'
import { V } from './kit.js'
import type { Viewport } from './viewport.js'
export {renderCatalogViews} from './catalog-views.js'

/** A synchronous draw. Restore the workbench's framebuffer before yielding
 * to the next animation tick, including when a material cannot be drawn. */
export function photograph(gl:T.WebGLRenderer,target:T.WebGLRenderTarget,frame:T.Scene,camera:T.Camera){
  const bg=gl.getClearColor(new T.Color()),old=gl.getRenderTarget(),a=gl.getClearAlpha()
  const w=target.width,h=target.height
  const data=new Uint8ClampedArray(w*h*4)
  try{
    gl.setRenderTarget(target);gl.setClearColor(0,0)
    gl.render(frame,camera)
    gl.readRenderTargetPixels(target,0,0,w,h,data)
  }finally{gl.setRenderTarget(old);gl.setClearColor(bg,a)}
  const canvas=document.createElement('canvas')
  canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d')!
  const pixels=ctx.createImageData(w,h)
  for(let y=0;y<h;y++)pixels.data.set(data.subarray(4*w*y,4*w*(y+1)),4*w*(h-y-1))
  ctx.putImageData(pixels,0,0)
  return canvas
}

/** A shared render target for small catalogue photographs. Loading tiles
 * never adds a model to the user's scene or spawns a WebGL context per tile. */
export class Thumbnails {
  private urls=new Map<string,Promise<string>>()
  private pending:Promise<unknown>=Promise.resolve()
  private target=new T.WebGLRenderTarget(224,156,{samples:4,colorSpace:T.SRGBColorSpace})
  get(view:Viewport,media:Media,id:string,variant=0){
    const site=view.active!.site,gl=view.gl
    const key=JSON.stringify([site.world.assets.find(a=>a.id===id)?.hash??id,variant,
      site.library.get(id)?.source==='procedural'?site.world.sky.season:''])
    const prior=this.urls.get(key)
    if(prior)return prior
    const make=async()=>{
      const model=await view.cache.models.get(site,media,id,variant)
      const frame=new T.Scene(),box=new T.Box3()
      for(const part of model.parts){
        const m=new T.Mesh(part.geometry,part.material)
        frame.add(m);box.expandByObject(m)
      }
      const d=box.getSize(V()),center=box.getCenter(V())
      const radius=Math.max(d.y,Math.hypot(d.x,d.z)*.64)*.69
      const camera=new T.OrthographicCamera(-radius*224/156,radius*224/156,radius,-radius,.001,radius*12)
      camera.position.copy(center).addScaledVector(V(.88,.5,1.34),radius*3)
      camera.lookAt(center)
      frame.add(new T.HemisphereLight(0xe2efff,0xffdfbb,1.7))
      const sun=new T.DirectionalLight(0xfff3df,2.9)
      sun.position.set(-2,3,4)
      frame.add(sun)
      const edge=new T.DirectionalLight(0xffdeb1,2.2)
      edge.position.set(0,2,-3);frame.add(edge)
      return photograph(gl,this.target,frame,camera).toDataURL('image/webp',.86)
    }
    const next=this.pending.then(make)
    this.pending=next.catch(()=>this.urls.delete(key))
    this.urls.set(key,next)
    return next
  }
  dispose(){this.target.dispose();this.urls.clear()}
}
