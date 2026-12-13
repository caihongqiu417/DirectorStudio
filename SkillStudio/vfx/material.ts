import * as T from 'three'
import type { Skill } from '../sdk/model.js'
import {inkFragment,inkPalette} from './ink.js'

// 可拾取的实体、轻薄带状表面和不参与拾取的光晕分开提交。
// 单层单次绘制，不随同屏的飞行体、命中数、粒子数创建新材质。
export type Part = 'charge' | 'body' | 'trail' | 'impact' | 'status'
export type Pass = 'surface' | 'ribbon' | 'spark'
export const enum Ink { Gem, Wing, Pearl, Ribbon, Halo, Star, Dust, Feather, Petal, Plate }

const vertexShader = /* glsl */ `
  attribute vec4 ink;
  uniform float groundY;
  varying vec2 vUv;
  varying vec3 viewPos;
  varying vec4 vInk;
  void main(){
    vUv=uv;
    vInk=ink;
    vec4 p=modelViewMatrix*vec4(position,1.);
    #ifdef SPRITE
      vec2 offset=(2.*uv-1.)*ink.z;
      vec3 up=normalize(modelViewMatrix[1].xyz);
      float pitch=length(up.xy);
      float clearance=position.y-groundY;
      // 在贴近地面时把面向镜头的粒子逐渐压到地面切平面。
      // 保留深度测试，避免光晕穿过前景人物，也不把光源抬到半空。
      if(clearance>=-.001 && clearance<ink.z*pitch+.012 && pitch>.0001){
        vec3 right=vec3(up.y,-up.x,0.)/pitch;
        vec3 tangent=cross(up,right);
        float free=clamp((clearance-.012)/(ink.z*pitch),0.,1.);
        p.xyz += up*max(0.,.012-clearance);
        p.xyz += right*offset.x+mix(tangent,vec3(up.xy/pitch,0.),free)*offset.y;
      }else p.xy += offset;
    #endif
    viewPos=p.xyz;
    gl_Position=projectionMatrix*p;
  }
`
const fragmentShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 viewPos;
  varying vec4 vInk;
  uniform vec3 tint;
  uniform vec3 accent;
  uniform float glow;
  uniform float time;
  uniform bool inkMode;

  float band(float x,float w){
    return 1.-smoothstep(w,w+max(fwidth(x),.002),abs(x));
  }
  float hash(vec2 p){
    vec3 h=fract(p.xyx * vec3(.1031,.1030,.0973));
    h+=dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
  }
  ${inkFragment}
  void main(){
    #ifndef SPRITE
    if(inkMode){
      #ifdef VEIL
        gl_FragColor=brushedInk(vUv);
      #else
        gl_FragColor=lacquer(vUv);
      #endif
    }else{
    #endif
    float u=vUv.x, v=vUv.y;
    vec3 hue=mix(pow(tint,vec3(.72)),pow(accent,vec3(.72)),smoothstep(.13,.72,vInk.y));
    vec3 c=pow(hue,vec3(2.2));
    vec3 light=mix(c,vec3(1.),.18);
    vec3 dark=pow(max(c,.002),vec3(2.5))*.062;
    float a=vInk.w;
    #ifdef SPRITE
      vec2 q=abs(vUv*2.-1.);
      float r=length(q);
      float fog=1.-smoothstep(.0,1.,r);
      if(vInk.x < 4.5){
        a *= fog*fog*glow*.63;
      }else if(vInk.x < 5.5){
        float spikes=pow(1.-min(1.,sqrt(q.x)+sqrt(q.y)),2.);
        a *= (spikes*4.+exp(-r*7.)*.7)*fog;
        c=mix(c,light*2.6,fog);
      }else{
        a *= (1.-smoothstep(.1,.44,r))+.24*fog;
        c=mix(c*.42,light*.93,fog);
      }
      if(inkMode)a*=vInk.x<4.5?.08:vInk.x<5.5?.13:.68;
    #elif defined(VEIL)
      float widthPos=abs(v*2.-1.);
      float interference=sin(u*19.-time*8.+v*3.);
      float strands=sin(v*21.+u*11.+interference*2.-time*4.)*.5+.5;
      float core=exp(-widthPos*6.);
      c=mix(c*.32,light,core*.75+.04*strands);
      c*=.5+.45*strands+core*(.86+glow);
      a*=smoothstep(0.,.7,1.-widthPos)*(.57+.42*strands+.13*interference);
    #else
      if(vInk.x < .5){
        // 切面法线在视图空间计算，光带随镜头角度和切面方向变化。
        vec3 n=normalize(cross(dFdx(viewPos),dFdy(viewPos)));
        vec3 eye=normalize(-viewPos);
        float fresnel=pow(1.-abs(dot(n,eye)),2.);
        vec3 refl=reflect(-eye,n);
        float streak=.5+.5*cos(7.*refl.x+4.*refl.z+v*3.+.5*time);
        float glint=pow(streak,11.);
        float edge=max(band(u,.028),band(1.-u,.028));
        float heart=pow(max(0.,1.-abs(v-.5)*2.),4.);
        float reflection=cos(13.*refl.z+u*1.67-v*3.81);
        c=mix(dark,c*.71,streak*streak*.79+v*.21);
        c+=light*(1.1*glint+edge*.33+heart*.19+fresnel*.68);
        c+=light*smoothstep(.82,.95,reflection)*.17;
      }else if(vInk.x < 1.5){
        // 沿翅脉的参数空间制作透明质感的分室、虹彩点和深色镶边。
        float w=v*2.-1.;
        float a1=w*.5+.47+.09*sin(u*4.-1.5)+.08*u*u;
        float stripe=a1*5.;
        float veins=band(sin(stripe*3.14159),.116);
        float spots=length(vec2((u-.763)*11.,(fract(stripe)-.5)*2.55));
        float eye=1.-smoothstep(.39,.57,spots);
        float stripeEdge=.866+.038*sin(a1*31.);
        float frame=smoothstep(stripeEdge-.03,stripeEdge,u);
        float rim=smoothstep(.83,.96,abs(w));
        float inlay=band(stripeEdge-.036-u,.007)*.68 + band(w+.91,.017);
        float pigment=.5+.5*cos(6.*u+4.*w+time*.6);
        float sheen=.5+.5*sin(14.*u-4.*w-time*.85);
        c*=.095+.7*pow(max(0.,sin(3.14159*u)),2.)+.21*fract(stripe);
        c*=.46+.6*pigment;
        c+=light*.42*sheen*sheen*(1.-smoothstep(.12,.87,u));
        c=mix(c,dark*.38,max(max(veins*.91,rim),frame));
        c=mix(c,dark,1.-smoothstep(.56,.86,spots));
        c+=accent*(eye*.83+inlay*1.4+.52*band(abs(w)-.976,.017));
        c+=light*step(.976,hash(floor(vUv*65.)))*.47;
      }else if(vInk.x < 2.5) {
        float rim=pow(abs(v*2.-1.),2.);
        float wave=.5+.5*cos(u*31.41593+sin(v*7.+time*2.)*3.+time*2.);
        vec3 n=normalize(cross(dFdx(viewPos),dFdy(viewPos)));
        float fresnel=pow(1.-abs(dot(n,normalize(-viewPos))),1.64);
        float plasma=pow(.5+.5*sin(u*87.96459 + 6.*sin(v*4.+time*1.4)+v*12.),10.);
        c=mix(dark,c, .51*wave*wave+rim*.37);
        c+=light*(pow(wave,15.)*.65+plasma*.24+fresnel*1.4);
      }else{
        float side=v*2.-1.;
        float edge=abs(side);
        float seam=band(edge-.88,.035);
        float midrib=band(side,.039);
        float fadeIn=smoothstep(.07,.6,u);
        vec3 n=normalize(cross(dFdx(viewPos),dFdy(viewPos)));
        float reflected=abs(dot(n,normalize(vec3(.1,.47,.81))));
        vec3 base=mix(dark*.69,c,fadeIn*(.23+.76*reflected));
        float shine=pow(.5+.5*cos(16.*u+side*2.65-time*1.75),6.);
        vec3 gold=mix(accent,vec3(1.),.062);
        if(vInk.x < 7.5){
          float comb=.5+.5*cos(73.8*u-edge*19.+u*u*16.);
          float strands=pow(comb,6.)*.26+.19*shine;
          c=base*(1.-edge*.61)+light*strands;
          c=mix(c,gold*1.24,midrib);
          c+=gold*(seam*.61+smoothstep(.73,.94,u)*.55);
        }else if(vInk.x < 8.5){
          float veins=cos(18.*side+sin(4.*u)*3.);
          float film=.5+.5*cos(4.*u+side*1.44);
          c=base*(.6+.4*film+.136*veins);
          c+=light*(.31*shine+.21*midrib+.13*fadeIn);
          c+=gold*(smoothstep(.63,.96,u)+.6*seam);
        }else{
          float frame=max(max(edge,(u-.56)*2.24),(.31-u)*4.5);
          float inlay=band(frame-.83,.046);
          float slit=band(u-.59+.11*side,.12)*band(edge,.36);
          c=mix(base*.68,dark,smoothstep(.69,.81,frame));
          c=mix(c,light*2.,slit);
          c+=gold*(1.45*inlay+.19*shine+.93*band(frame-1.,.019));
          c+=light*band(u-.37,.024)*band(edge,.65)*.88;
        }
      }
      c*=vInk.z;
    #endif
    #ifndef SPRITE
      c*=.62+.38*glow;
    #endif
    gl_FragColor=vec4(c,clamp(a,0.,1.));
    #ifndef SPRITE
    }
    #endif
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

const stride = 9
function buffer(capacity:number){
  const geometry = new T.BufferGeometry()
  const data = new T.InterleavedBuffer(new Float32Array(stride*capacity), stride)
  data.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', new T.InterleavedBufferAttribute(data,3,0))
  geometry.setAttribute('uv', new T.InterleavedBufferAttribute(data,2,3))
  geometry.setAttribute('ink', new T.InterleavedBufferAttribute(data,4,5))
  const indices = new T.BufferAttribute(new Uint32Array(6*capacity),1)
  indices.setUsage(T.DynamicDrawUsage)
  geometry.setIndex(indices)
  return {geometry,data,indices}
}

export class Batch {
  private store = buffer(512)
  private used = 0
  private count = 0
  private readonly bounds = new T.Box3()
  readonly mesh:T.Mesh<T.BufferGeometry,T.ShaderMaterial>
  constructor(part:Part,pass:Pass){
    const sprite=pass==='spark', surface=pass==='surface'
    const material=new T.ShaderMaterial({
      vertexShader,fragmentShader,defines:sprite?{SPRITE:1}:surface?{}:{VEIL:1},
      uniforms:{tint:{value:new T.Color()},accent:{value:new T.Color()},inkMode:{value:false},time:{value:0},glow:{value:1},groundY:{value:0}},
      side:T.DoubleSide,transparent:!surface,depthWrite:surface,depthTest:true,
      blending:sprite?T.AdditiveBlending:T.NormalBlending,forceSinglePass:true,
    })
    const mesh=this.mesh=new T.Mesh(this.store.geometry,material)
    mesh.name='VFX/'+part+'/'+pass
    mesh.userData.part=part
    mesh.frustumCulled=false
    mesh.visible=false
    mesh.renderOrder=sprite?6:surface?0:3
    if(sprite) mesh.raycast=()=>{}
  }
  reset(){
    this.mesh.visible=false
    this.store.geometry.setDrawRange(0,0)
    this.used=this.count=0
    this.bounds.makeEmpty()
  }
  private grow(){
    const old=this.store, next=buffer(old.data.count*2)
    next.data.array.set(old.data.array)
    next.indices.array.set(old.indices.array)
    this.store=next
    this.mesh.geometry=next.geometry
    old.geometry.dispose()
  }
  vertex(p:T.Vector3,u:number,v:number,mode:Ink,hue:number,size:number,alpha:number){
    if(this.used>=this.store.data.count) this.grow()
    const array=this.store.data.array
    let i=this.used*stride
    array[i++]=p.x; array[i++]=p.y; array[i++]=p.z
    array[i++]=u; array[i++]=v
    array[i++]=mode; array[i++]=hue; array[i++]=size; array[i]=alpha
    this.bounds.expandByPoint(p)
    return this.used++
  }
  tri(i:number,j:number,k:number){
    if(this.count+3>this.store.indices.count) this.grow()
    const a=this.store.indices.array
    a[this.count++]=i; a[this.count++]=j; a[this.count++]=k
  }
  connect(i:number){
    this.tri(i-2,i-1,i); this.tri(i,i-1,i+1)
  }
  emit(p:T.Vector3,radius:number,hue:number,alpha:number,mode=Ink.Star){
    if(radius<.0001||alpha<.001) return
    const i=this.vertex(p,0,0,mode,hue,radius,alpha)
    this.vertex(p,0,1,mode,hue,radius,alpha)
    this.vertex(p,1,0,mode,hue,radius,alpha)
    this.vertex(p,1,1,mode,hue,radius,alpha)
    this.connect(i+2)
  }
  commit(skill:Skill,time:number,tint=skill.color,groundY=0){
    if(!this.count)return
    const {data,indices,geometry}=this.store
    geometry.setDrawRange(0,this.count)
    // 只把本帧有效数据提交给 GPU；射线拾取的包围体也不能包含上一次峰值留下的顶点。
    geometry.boundingBox=this.bounds
    this.bounds.getBoundingSphere(geometry.boundingSphere??=new T.Sphere())
    data.clearUpdateRanges()
    indices.clearUpdateRanges()
    data.addUpdateRange(0,this.used*stride)
    indices.addUpdateRange(0,this.count)
    data.needsUpdate=indices.needsUpdate=true
    const u=this.mesh.material.uniforms
    u.tint.value.set(tint)
    u.accent.value.set(skill.accent)
    u.inkMode.value=skill.expression?.shade==='ink'
    if(u.inkMode.value)inkPalette(u.tint.value,u.accent.value)
    u.glow.value=skill.glow
    u.groundY.value=groundY
    u.time.value=time
    this.mesh.visible=true
  }
  dispose(){
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.mesh.removeFromParent()
  }
}
