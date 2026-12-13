import * as T from 'three'
import { horizontal, clamp } from '../sdk/geometry.js'
import type { XZ, XYZ } from '../sdk/model.js'
import type { Stroke } from '../sdk/selection.js'
import type { SceneView } from './set.js'

/** RGB carries the low byte first. Zero means background, 1 is terrain
 * and 2 is global water. IDs 3..n point into the same compiled world. */
import type { SurfaceFrame } from '../sdk/preview.js'
export type { SurfaceFrame } from '../sdk/preview.js'
import { flowerWind } from './wildflowers.js'
const vertexShader=`
  ${flowerWind}
  uniform bool isFlower;
  uniform float objectIndex;
  uniform mat3 uvTransform;
  uniform float wind, time;
  flat out float key;
  out vec3 viewNormal;
  out float metres;
  out vec2 st;
  void main(){
    vec3 p=position;
    mat4 transform=modelViewMatrix;
    key=objectIndex;
    #ifdef USE_INSTANCING
      transform*=instanceMatrix;
      key=instanceColor.r;
      if(isFlower)p=bendFlower(p,modelMatrix*instanceMatrix,time,wind);
      else {
      float phase=dot(instanceMatrix[3].xz,vec2(.52,.37))+time*1.55+p.y*.6;
      p.x+=wind*.011*max(0.,p.y)*(.62*sin(phase)+.38*sin(phase*1.85+p.x*2.));
      }
    #endif
    st=(uvTransform*vec3(uv,1.)).xy;
    viewNormal=transpose(inverse(mat3(transform)))*normal;
    vec4 q=transform*vec4(p,1.);
    metres=-q.z;
    gl_Position=projectionMatrix*q;
  }`
const fragmentShader=`
  precision highp float;
  uniform sampler2D cutout;
  uniform float threshold;
  flat in float key;
  in vec3 viewNormal;
  in float metres;
  in vec2 st;
  layout(location=0) out vec4 id;
  layout(location=1) out vec4 depth;
  layout(location=2) out vec4 direction;
  vec4 pack24(float x) {
    return vec4(mod(x,256.),mod(floor(x/256.),256.),floor(x/65536.),255.)/255.;
  }
  void main(){
    if(threshold>0. && texture(cutout,st).a<threshold)discard;
    id=pack24(key);
    depth=pack24(floor(metres*1000.+.5));
    direction=vec4(normalize(viewNormal)*(gl_FrontFacing?.5:-.5)+.5,1.);
  }`

/** Independent pass with the same matrices, culling, depth and leaf masks.
 * Ignore decorative grass and UI. Reflectors are plain geometry in this pass.
 * Share vertex buffers without swapping live materials, lights or textures. */
export function surfaceSampler(gl:T.WebGLRenderer,s:SceneView) {
  const scene=new T.Scene()
  const keys=[null,null,null,...s.site.objects.map(o=>o.id)]
  if(keys.length>0xffffff)throw Error('对象数量超过可见面编码容量。')
  const index=new Map(keys.map((key,i)=>[key,i]))
  const makeTarget=()=>new T.WebGLRenderTarget(1,1,{count:3,minFilter:T.NearestFilter,magFilter:T.NearestFilter})
  const frame=makeTarget(),pixel=makeTarget()
  const clock={value:0}
  const disposables:{dispose:()=>void}[]=[frame,pixel]
  const dispose=()=>disposables.forEach(x=>x.dispose())
  try{
    s.root.updateMatrixWorld(true)
    s.root.traverseVisible(o=>{
      if(!(o instanceof T.Mesh)||o.userData.detail)return
      let owner:T.Object3D|null=o
      while(owner&&!owner.userData.id)owner=owner.parent
      const id=owner?index.get(owner.userData.id):o===s.land.mesh?1:o.userData.water?2:0
      const make=(m:T.MeshStandardMaterial)=>{
        const map=m.map
        if(map?.matrixAutoUpdate)map.updateMatrix()
        const mat=new T.ShaderMaterial({
          glslVersion:T.GLSL3, vertexShader, fragmentShader, side:m.side, toneMapped:false,
          uniforms:{objectIndex:{value:id??0},threshold:{value:map?m.alphaTest:0},cutout:{value:map??null},
            uvTransform:{value:map?.matrix??new T.Matrix3()},time:clock,isFlower:{value:m.name==='wildflower'},wind:{value:m.name==='leaf'||m.name==='wildflower'?s.site.world.sky.wind:0}},
        })
        disposables.push(mat)
        return mat
      }
      const material=Array.isArray(o.material)?o.material.map(make):make(o.material)
      let proxy:T.Mesh
      if(o instanceof T.InstancedMesh){
        const batch=new T.InstancedMesh(o.geometry,material,o.count)
        batch.instanceMatrix.copy(o.instanceMatrix)
        for(let i=0;i<o.count;i++)batch.setColorAt(i,new T.Color(index.get(o.userData.ids[i])!,0,0))
        disposables.push(batch)
        proxy=batch
      }else proxy=new T.Mesh(o.geometry,material)
      proxy.matrixAutoUpdate=false
      proxy.matrix.copy(o.matrixWorld)
      proxy.renderOrder=o.renderOrder
      scene.add(proxy)
    })
  }catch(e){dispose();throw e}
  // A compiled scene is immutable. Only the camera, wind clock and buffer
  // dimensions change between samples. Each read still owns its plane bytes.
  function capture(cam:T.Camera,width:number,height:number,time:number,target=frame):SurfaceFrame {
    clock.value=time
    cam.updateMatrixWorld()
    target.setSize(width,height)
    const before=gl.getRenderTarget(),color=gl.getClearColor(new T.Color()),alpha=gl.getClearAlpha()
    const read=(channel:number)=>{
      const out=new Uint8Array(width*height*4)
      gl.readRenderTargetPixels(target,0,0,width,height,out,0,channel)
      // Store every plane top-left first to match browser pointer coordinates.
      const row=width*4,tmp=new Uint8Array(row)
      for(let y=0;y<Math.floor(height/2);y++){
        const a=y*row,b=(height-y-1)*row
        tmp.set(out.subarray(a,a+row));out.copyWithin(a,b,b+row);out.set(tmp,b)
      }
      return out
    }
    try{
      gl.setClearColor(0,0)
      gl.setRenderTarget(target)
      gl.render(scene,cam)
      return {width,height,keys:keys.slice(),id:read(0),depth:read(1),normal:read(2),
        projection:cam.projectionMatrix.toArray(),cameraToWorld:cam.matrixWorld.toArray()}
    }finally{
      gl.setRenderTarget(before)
      gl.setClearColor(color,alpha)
    }
  }
  // A triangle hit inside a cutout is ambiguous. Render only that pixel with
  // the actual view's pixel footprint so mip selection matches the ID pass.
  function contact(cam:T.PerspectiveCamera|T.OrthographicCamera,uv:XZ,width:number,height:number,time:number){
    const crop=cam.clone()
    const x=clamp(Math.floor(uv[0]*width),0,width-1),y=clamp(Math.floor(uv[1]*height),0,height-1)
    crop.setViewOffset(width,height,x,y,1,1)
    const f=capture(crop,1,1,time,pixel),hit=atPixel(f,0,0)
    if(!hit)return null
    const normal=new T.Vector3().fromArray(f.normal).multiplyScalar(2/255).subScalar(1).transformDirection(crop.matrixWorld)
    return {id:hit.id??undefined,point:hit.point,normal:normal.toArray()}
  }
  return {capture,contact,dispose}
}

export function unpack(bytes:Uint8Array,i:number){
  return bytes[i]+bytes[i+1]*256+bytes[i+2]*65536
}
export function atPixel(f:SurfaceFrame,x:number,y:number){
  const i=(y*f.width+x)*4, z=unpack(f.depth,i)/1000
  if(!z)return null
  const proj=new T.Matrix4().fromArray(f.projection)
  const ndcZ=new T.Vector3(0,0,-z).applyMatrix4(proj).z
  const point=new T.Vector3((x+.5)*2/f.width-1,1-(y+.5)*2/f.height,ndcZ)
    .applyMatrix4(proj.invert()).applyMatrix4(new T.Matrix4().fromArray(f.cameraToWorld)).toArray()
  return {id:f.keys[unpack(f.id,i)],point}
}

/** Even/odd scanline fill includes thin visible shapes inside the outline.
 * The pen samples every crossed pixel, so sparse pointer events cannot jump a rail. */
export function visibleStroke(f:SurfaceFrame,trace:XZ[],tool:'brush'|'loop'):Stroke{
  if(!trace.length||tool==='loop'&&trace.length<3)throw Error('请在画面里绘制完整笔迹。')
  const {width:w,height:h}=f
  const pixels=trace.map(([x,y])=>[clamp(x)*w,clamp(y)*h] as XZ)
  const seen=new Set<string>(),samples:XYZ[]=[]
  function visit(x:number,y:number,record:boolean){
    const id=f.keys[unpack(f.id,4*(x+y*w))]
    if(!id)return
    if(record||!seen.has(id)){
      const p=atPixel(f,x,y)
      if(p)samples.push(p.point)
    }
    seen.add(id)
  }
  if(tool==='loop'){
    for(let y=0;y<h;y++){
      const cuts:number[]=[]
      for(let i=0;i<pixels.length;i++){
        const [x0,y0]=pixels[i],[x1,y1]=pixels[(i+1)%pixels.length]
        if((y0>y+.5)!==(y1>y+.5))cuts.push(x0+(y+.5-y0)*(x1-x0)/(y1-y0))
      }
      cuts.sort((a,b)=>a-b)
      for(let j=0;j<cuts.length;j+=2)
        for(let x=Math.ceil(cuts[j]-.5);x<cuts[j+1]-.5;x++)visit(x,y,false)
    }
  }else{
    let [x,y]=pixels[0]
    for(const [u,v] of pixels){
      const n=Math.max(1,Math.ceil(Math.max(Math.abs(u-x),Math.abs(v-y))))
      for(let i=0;i<=n;i++)visit(Math.min(w-1,Math.floor(x+(u-x)*i/n)),Math.min(h-1,Math.floor(y+(v-y)*i/n)),i===n)
      x=u;y=v
    }
  }
  if(!seen.size||!samples.length)throw Error('未命中可见物件。要画地形或散布，请切到地表。')
  return {tool,radius:0,points:samples.map(horizontal),surface:{ids:[...seen],samples}}
}
