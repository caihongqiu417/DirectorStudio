import * as T from 'three'
import type {XYZ} from '../sdk/model.js'
import type {Palette} from './kit.js'

/** Local metres, with the outgoing axis pointing away from the wall.
 * Only the architectural mesh builder decides which apertures are lit. */
export interface Aperture {
  center:XYZ, normal:XYZ, area:number, intensity:number, color:T.Color
}
export interface Emitter {
  center:T.Vector3, normal:T.Vector3, radius:number, softness:number, energy:T.Color
}

export function placeEmitter(source:Aperture,world:T.Matrix4,night:number):Emitter {
  const normal=new T.Vector3(...source.normal).applyMatrix3(new T.Matrix3().getNormalMatrix(world))
  // A transformed surface scales by |det(M)| times the inverse-transpose normal length.
  const area=source.area*Math.abs(world.determinant())*normal.length()
  normal.normalize()
  const center=new T.Vector3(...source.center).applyMatrix4(world)
  // A standard emissive panel is calibrated to four irradiance units per
  // square metre at normal incidence one metre away. Limit the far field
  // of very large apertures, and spread the near field over an equal-area disk.
  const energy=source.color.clone().multiplyScalar(4*source.intensity*night*Math.min(area,6))
  const peak=Math.max(energy.r,energy.g,energy.b)
  const radius=Math.min(9,Math.sqrt(peak/.075))
  return {center,normal,radius,softness:Math.max(.05,area/Math.PI),energy}
}

// Cluster in world space, so moving the camera never changes light selection.
// The table and the per-cell index lists share one WebGL2 texture with the sources.
// This avoids both a shader variant per light count and a sampler per building.
const stride=1024
export function clusterLights(sources:Emitter[]){
  const lights=sources.filter(l=>l.radius>0)
  if(!lights.length)return
  const bounds=new T.Box3()
  for(const {center,radius} of lights){
    bounds.expandByPoint(center.clone().addScalar(radius))
    bounds.expandByPoint(center.clone().addScalar(-radius))
  }
  const origin=bounds.min,extent=bounds.getSize(new T.Vector3())
  let cell=4
  const dims=new T.Vector3()
  const resize=()=>{dims.copy(extent).divideScalar(cell).ceil().max(new T.Vector3(1,1,1));return dims.x*dims.y*dims.z}
  while(resize()>262144)cell*=2
  const count=resize()
  const tiles=new Map<number,number[]>()
  let entries=0
  const q=new T.Vector3(),offset=new T.Vector3()
  for(let i=0;i<lights.length;i++){
    const {center,radius,normal}=lights[i]
    q.copy(center).sub(origin).divideScalar(cell)
    const r=radius/cell
    const min=q.clone().addScalar(-r).floor().max(new T.Vector3())
    const end=q.clone().addScalar(r).ceil().min(dims)
    const support=.5*(Math.abs(normal.x)+Math.abs(normal.y)+Math.abs(normal.z))
    for(let z=min.z;z<end.z;z++)for(let y=min.y;y<end.y;y++)for(let x=min.x;x<end.x;x++){
      offset.set(x+.5,y+.5,z+.5).sub(q)
      if(normal.dot(offset)+support<=0)continue
      const dx=Math.max(0,Math.abs(offset.x)-.5),dy=Math.max(0,Math.abs(offset.y)-.5),dz=Math.max(0,Math.abs(offset.z)-.5)
      if(dx*dx+dy*dy+dz*dz>=r*r)continue
      const key=x+dims.x*(y+dims.y*z)
      let ids=tiles.get(key)
      if(!ids)tiles.set(key,ids=[])
      ids.push(i);entries++
    }
  }
  const start=count+lights.length*3
  const height=Math.ceil((start+Math.ceil(entries/4))/stride)
  if(height>4096)throw Error('发光窗户过多，请减少同时亮灯的建筑。')
  const data=new Float32Array(stride*height*4)
  for(let i=0;i<lights.length;i++){
    const {center,normal,radius,softness,energy}=lights[i]
    data.set([center.x,center.y,center.z,radius*radius,normal.x,normal.y,normal.z,softness,energy.r,energy.g,energy.b,0],(count+i*3)*4)
  }
  let next=start*4
  for(const [key,ids] of tiles){
    data[key*4]=next
    data[key*4+1]=ids.length
    for(const id of ids)data[next++]=count+id*3
  }
  return {data,origin,dims,cell,height}
}

const header=`
uniform highp sampler2D facadeTable;
uniform vec4 facadeGrid;
uniform ivec3 facadeSize;
uniform bool facadeEnabled;
vec4 facadeRecord(int i){
  int width=textureSize(facadeTable,0).x;
  return texelFetch(facadeTable,ivec2(i%width,i/width),0);
}
vec3 facadeIrradiance(vec3 pos,vec3 n){
  ivec3 tile=ivec3(floor((pos-facadeGrid.xyz)/facadeGrid.w));
  if(any(lessThan(tile,ivec3(0)))||any(greaterThanEqual(tile,facadeSize)))return vec3(0.);
  int key=tile.x+facadeSize.x*(tile.y+facadeSize.y*tile.z);
  ivec2 list=ivec2(facadeRecord(key).xy);
  vec3 total=vec3(0.);
  for(int j=0;j<list.y;j++){
    int slot=list.x+j;
    int index=int(facadeRecord(slot/4)[slot%4]);
    vec4 source=facadeRecord(index);
    vec3 delta=source.xyz-pos;
    float d2=dot(delta,delta);
    if(d2>=source.w)continue;
    vec4 plane=facadeRecord(index+1);
    vec3 L=delta*inversesqrt(max(.00001,d2));
    float outgoing=max(0.,-dot(L,plane.xyz));
    float incoming=max(0.,dot(L,n));
    float fade=1.-d2/source.w;
    total+=facadeRecord(index+2).rgb*(outgoing*incoming*fade*fade/(d2+plane.w));
  }
  return total;
}
`

/** Contribute to diffuse irradiance before the material BRDF, AO and display
 * transform. Scene-local palette only. Never mutate shared GLB materials. */
export function lightFacades(pal:Palette,emitters:Emitter[]){
  const packed=clusterLights(emitters)
  if(!packed)return
  const {data,height,origin,dims,cell}=packed
  const map=new T.DataTexture(data,stride,height,T.RGBAFormat,T.FloatType)
  map.needsUpdate=true
  const enabled={value:true}
  const uniforms={facadeTable:{value:map},facadeGrid:{value:new T.Vector4(origin.x,origin.y,origin.z,cell)},
    facadeSize:{value:dims.toArray()},facadeEnabled:enabled}
  const marker='#include <lights_fragment_maps>'
  for(const mat of new Set(pal.all.values())){
    const compile=mat.onBeforeCompile.bind(mat)
    const key=mat.customProgramCacheKey()
    mat.customProgramCacheKey=()=>key+'/facade-v1'
    mat.onBeforeCompile=(shader,renderer)=>{
      compile(shader,renderer)
      Object.assign(shader.uniforms,uniforms)
      if(!shader.fragmentShader.includes(marker))throw Error('需要核对当前版本的材质光照接口。')
      shader.fragmentShader=header+shader.fragmentShader.replace(marker,marker+`
        if(facadeEnabled){
          vec3 receiver=cameraPosition-vViewPosition*mat3(viewMatrix);
          irradiance+=facadeIrradiance(receiver,geometryNormal*mat3(viewMatrix));
        }`)
    }
  }
  return {enabled,dispose:()=>map.dispose()}
}
