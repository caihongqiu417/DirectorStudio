import * as T from 'three'
import type {Media} from './library.js'
import type {Viewport} from './viewport.js'

// Azimuth from +Z towards +X and elevation in degrees. Opposite pairs keep
// front/back details and the low pair exposes profiles that a top view hides.
export const catalogAngles=[[32,28],[212,28],[-53,8],[127,8]] as const
const size=224,side=size*2,span=Math.round(size*.85)

function square(n:number){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=n
  return canvas.getContext('2d')!
}

/** Cut out the visible silhouette, including alpha-tested foliage. The
 * transparent padding is centred on the pixels, not hidden geometry. */
function pack(pixels:ImageData,input:CanvasRenderingContext2D,output:CanvasRenderingContext2D){
  const data=pixels.data
  let x0=side,y0=side,x1=-1,y1=-1
  for(let j=3;j<data.length;j+=4){
    const a=data[j]
    if(!a)continue
    const i=(j-3)/4,x=i%side,y=Math.floor(i/side)
    x0=Math.min(x0,x);x1=Math.max(x1,x)
    y0=Math.min(y0,y);y1=Math.max(y1,y)
    // Transparent material blending premultiplies linear RGB. Canvas
    // ImageData takes straight sRGB, so undo the blend in linear light.
    if(a<255)for(let k=j-3;k<j;k++){
      const s=data[k]/255,c=(s<=.04045?s/12.92:((s+.055)/1.055)**2.4)*255/a
      data[k]=255*(c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055)
    }
  }
  if(x1<0)throw Error('该角度没有可见的模型表面。')
  if(Math.min(x0,y0,side-1-x1,side-1-y1)<1)throw Error('模型超出取景边缘。')
  input.putImageData(pixels,0,0)
  const width=x1+1-x0,height=y1+1-y0,f=span/Math.max(width,height)
  output.clearRect(0,0,size,size)
  // WebGL returns the bottom row first. Flip when resampling the 2x image.
  output.setTransform(f,0,0,-f,(size-f*(x0+x1+1))/2,(size+f*(y0+y1+1))/2)
  output.drawImage(input.canvas,0,0)
  output.resetTransform()
  return output.canvas.toDataURL('image/png')
}

/** PNGs for image retrieval. Uses the viewport's real static prototype,
 * never its scene, camera, floor, object tint, season or animation state. */
export async function renderCatalogViews(view:Viewport,media:Media,id:string,variant=0):Promise<string[]>{
  const site=view.active?.site,item=site?.library.get(id)
  if(!site||!item||item.source==='procedural')throw Error('请选择已载入的静态模型。')
  if(!Number.isInteger(variant)||variant<0||variant>=(item.variants?.length??1))throw Error('模型变体编号无效。')
  const model=await view.cache.models.get(site,media,id,variant)
  const scene=new T.Scene(),box=new T.Box3()
  for(const {geometry,material} of model.parts){
    const mesh=new T.Mesh(geometry,material)
    box.expandByObject(mesh);scene.add(mesh)
  }
  const {center,radius}=box.getBoundingSphere(new T.Sphere())
  if(!Number.isFinite(radius)||radius<=0)throw Error('模型没有可用的范围。')
  // A sphere encloses all corners even for uncentred or hanging components.
  const r=radius*1.035,camera=new T.OrthographicCamera(-r,r,r,-r,r,5*r)
  const key=new T.DirectionalLight(0xfff5e9,2.45),rim=new T.DirectionalLight(0xe3f0ff,1.72)
  scene.add(key,rim,new T.HemisphereLight(0xf9fbff,0xffe9d4,1.8))
  const input=square(side),output=square(size),pixels=input.createImageData(side,side)
  output.imageSmoothingQuality='high'
  const gl=view.gl,old=gl.getRenderTarget(),face=gl.getActiveCubeFace(),level=gl.getActiveMipmapLevel()
  const color=gl.getClearColor(new T.Color()),alpha=gl.getClearAlpha()
  const target=new T.WebGLRenderTarget(side,side,{colorSpace:T.SRGBColorSpace})
  const result:string[]=[]
  try{
    gl.setRenderTarget(target);gl.setClearColor(0,0)
    for(const [yaw,elevation] of catalogAngles){
      const angle=T.MathUtils.degToRad(yaw)
      camera.position.setFromSphericalCoords(3*r,T.MathUtils.degToRad(90-elevation),angle).add(center)
      camera.lookAt(center)
      key.position.set(-2.7,4.3,3.3).applyAxisAngle(camera.up,angle)
      rim.position.set(2,2,-3.5).applyAxisAngle(camera.up,angle)
      if(!gl.autoClear)gl.clear()
      gl.render(scene,camera)
      gl.readRenderTargetPixels(target,0,0,side,side,pixels.data)
      result.push(pack(pixels,input,output))
    }
  }finally{
    gl.setRenderTarget(old,face,level);gl.setClearColor(color,alpha)
    target.dispose()
  }
  return result
}
