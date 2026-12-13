import * as T from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { clamp, deg, ease } from '../sdk/geometry.js'
import type { World } from '../sdk/model.js'
import { V } from './kit.js'

export class Skies {
  private skies=new Map<string,Promise<T.DataTexture>>()
  get(name:string) {
    if(!this.skies.has(name)){
      this.skies.set(name,new HDRLoader().loadAsync('./data/skies/'+name+'.hdr').then(tex=>{
        tex.mapping=T.EquirectangularReflectionMapping
        return tex
      }))
    }
    return this.skies.get(name)!
  }
  dispose(){for(const p of this.skies.values())void p.then(t=>t.dispose())}
}
export interface Lighting {
  dir:T.Vector3, sun:T.DirectionalLight, color:T.Color,
  fill:T.HemisphereLight, air:T.Color, density:number, day:number, exposure:number
}
export async function lightScene(scene:T.Scene,doc:World,skies:Skies):Promise<Lighting> {
  const {sky:k,terrain:t}=doc
  const angle=k.azimuth*deg
  const cycle=Math.sin(Math.PI*(k.hour-6)/12)
  const day=ease(-.2,.22,cycle)
  const low=1-ease(.06,.79,cycle)
  // Transition between the low sun and a higher, cool night key without
  // jumping the shadow direction as the sky crosses civil twilight.
  const night=1-day
  const altitude=(clamp(cycle*63,7,62)+28*night)*deg
  const dir=V(Math.sin(angle)*Math.cos(altitude),Math.sin(altitude),Math.cos(angle)*Math.cos(altitude))
  const warmth=clamp(low*.92+k.warmth*.75-k.cloud*.19)
  // Low sun is warm. Away from the sun the sky is still blue. Ambient
  // reflection, open-sky irradiance and aerial perspective are separate terms.
  const color=new T.Color(0x91bbff).lerp(new T.Color(0xfff6e5).lerp(new T.Color(0xffbd6e),warmth),day)
  const air=new T.Color(0x415c85).lerp(new T.Color(0x77ade1).lerp(new T.Color(0xb3c6d9),k.cloud),day)
  const source=k.cloud>.57?'mist':low>.49?'sunset':'clear'
  const environment=await skies.get(source)
  scene.background=environment
  scene.environment=environment
  scene.environmentRotation.y=scene.backgroundRotation.y=angle+.42
  // A captured HDRI includes its own bright sun. Limit its contribution to
  // avoid a second, shadowless key. Hazy skies carry more diffuse irradiance.
  scene.environmentIntensity=(.045+.19*day)*(.72+k.cloud*.8)
  scene.backgroundIntensity=(.017+.61*day+.026*night)*(1-k.cloud*.32)
  scene.backgroundBlurriness=.018+.064*k.cloud
  const strength=(.34+day*(6.2+low*4.5)+.54*night)*(1-k.cloud*.89)*k.sun
  const sun=new T.DirectionalLight(color,strength)
  const reach=clamp(t.span*.44,21,92)
  sun.position.copy(dir).multiplyScalar(reach*2.55)
  Object.assign(sun.shadow.camera,{left:-reach,right:reach,top:reach,bottom:-reach,near:.3,far:reach*5.5})
  sun.shadow.camera.updateProjectionMatrix()
  sun.castShadow=true
  sun.shadow.mapSize.set(3072,3072)
  sun.shadow.bias=-.000095
  sun.shadow.normalBias=.025
  sun.shadow.radius=1.55
  sun.name='主光'
  scene.add(sun,sun.target)
  const skyColor=new T.Color(0x8dbaff).lerp(new T.Color(0xe2efff),k.cloud)
  // Lift sky irradiance in the shadows independently of lamps and bloom.
  // A blue ground return keeps unlit paths distinct from warm entrances.
  const groundColor=new T.Color(0xaa9683).lerp(new T.Color(0x77819c),night)
  const fill=new T.HemisphereLight(skyColor,groundColor,.13+day*(.7+k.cloud*.45)+night*(.18+.08*k.cloud))
  scene.add(fill)
  // Extinction per metre. Apply exactly once in the linear HDR pass.
  const density=(.0015+k.haze*.035)/Math.sqrt(Math.max(1,t.span/105))
  scene.fog=null
  return {dir,sun,fill,air,density,day,color,exposure:Math.pow(2,k.exposure)*(.92+night*.65)}
}

/** HDR post process. Sample neighbouring world positions (not raw depth deltas),
 * then apply contact darkening, distance haze and light bloom in linear space.
 * UI and selection lines render in a separate overlay, outside the look. */
export class Film {
  target=new T.WebGLRenderTarget(16,16,{type:T.HalfFloatType,samples:4,
    depthTexture:new T.DepthTexture(16,16,T.UnsignedIntType)})
  material=new T.ShaderMaterial({
    depthTest:false,depthWrite:false,
    uniforms:{
      image:{value:this.target.texture},depthImage:{value:this.target.depthTexture},pitch:{value:new T.Vector2()},
      invProj:{value:new T.Matrix4()},viewToWorld:{value:new T.Matrix4()},sun:{value:V()},
      haze:{value:new T.Color()},light:{value:new T.Color()},density:{value:0},day:{value:1},
      damp:{value:0},strength:{value:1},fog:{value:0},
    },
    vertexShader:`
      varying vec2 at;
      void main(){
        at=uv;
        gl_Position=vec4(position.xy,0.,1.);
      }`,
    fragmentShader:`
      varying vec2 at;
      uniform vec2 pitch;
      uniform sampler2D image,depthImage;
      uniform mat4 invProj,viewToWorld;
      uniform vec3 sun,haze,light;
      uniform float density,day,strength,damp,fog;
      vec3 positionAt(vec2 uv){
        float z=texture2D(depthImage,uv).r;
        vec4 p=invProj*vec4(uv*2.-1.,z*2.-1.,1.);
        return p.xyz/p.w;
      }
      float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
      void main(){
        vec3 c=texture2D(image,at).rgb;
        vec3 v=positionAt(at);
        vec3 worldDir=normalize(mat3(viewToWorld)*v);
        float z=max(.01,-v.z);
        float dist=length(v);
        vec3 normal=normalize(cross(dFdx(v),dFdy(v)));
        vec3 glow=vec3(0.);
        float occlusion=0.;
        float aoRadius=clamp(.48/z, .002, .053);
        float salt=fract(dot(floor(gl_FragCoord.xy),vec2(.125,.4375)))*6.28;
        vec2 spiral=vec2(cos(salt),sin(salt));
        for(int i=0;i<14;i++){
          float u=(float(i)+.6)/14.;
          spiral=mat2(-.737,.675,-.675,-.737)*spiral;
          vec2 delta=spiral*vec2(pitch.x/pitch.y,1.);
          vec3 diff=positionAt(at+delta*aoRadius*u*u)-v;
          float len=length(diff);
          occlusion+=clamp((dot(normal,diff)-.003)/max(.008,len)-.12,0.,1.)*(1.-smoothstep(.11,1.24,len));
          vec3 br=texture2D(image,at+delta*(.002+.019*u*u)).rgb;
          glow+=min(br,vec3(4.5))*smoothstep(1.15,3.1,luma(br));
        }
        if(z<128.) c*=1.-strength*min(.53,occlusion*.145)*(1.-smoothstep(46.,120.,z));
        float alignment=max(0.,dot(worldDir,sun));
        if(fog>0.){
          // Grazing rays traverse more of the low mist. Optical thickness
          // is continuous at the camera and follows actual surface distance.
          float up=smoothstep(.01,.5,worldDir.y);
          float optical=dist*density*mix(1.,.56,up);
          float mist=1.-exp(-optical*smoothstep(0.,.68,optical));
          float forward=pow(alignment,9.);
          vec3 scatter=mix(haze,light,forward*.87)*(.22+.5*day);
          if(texture2D(depthImage,at).r>=1.){
            // The dusk HDR contains a bright orange solar disc even at
            // midnight. At night retain cloud luminance, not solar chroma.
            c=mix(vec3(.40,.68,1.08)*min(luma(c),.15),c,day);
            c*=mix(vec3(.75,.83,1.02),vec3(.29,.59,1.13),smoothstep(.0,.36,worldDir.y));
            mist=mix(.18,.025,up);
          }
          c=mix(c,scatter,mist);
          c+=light*day*(.28*forward+1.24*pow(alignment,185.))*min(1.,optical);
        }
        c+=glow*(.16/14.)*strength;
        float l=luma(c);
        if(fog>0.){
          c*=mix(vec3(.94,1.,1.13),vec3(1.04,1.01,.97),smoothstep(.035,.55,l));
        }else{
          c=mix(c,vec3(l),.045*strength);
          c*=mix(vec3(.93,.99,1.06),vec3(1.06,1.01,.94),smoothstep(.02,.65,l)*strength+.44*(1.-strength));
        }
        c*=1.-strength*.19*dot(at-.5,at-.5);
        gl_FragColor=vec4(max(c,vec3(0.)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  quad=new FullScreenQuad(this.material)
  render(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.Camera,lighting:Lighting,beauty:boolean) {
    const {dir,color,air,density,exposure,day}=lighting
    const res=renderer.getDrawingBufferSize(new T.Vector2())
    if(this.target.width!==res.x||this.target.height!==res.y)this.target.setSize(res.x,res.y)
    renderer.toneMappingExposure=beauty?exposure:.96
    renderer.setRenderTarget(this.target)
    renderer.render(scene,camera)
    renderer.setRenderTarget(null)
    const u=this.material.uniforms
    u.pitch.value.set(1/res.x,1/res.y)
    u.invProj.value.copy(camera.projectionMatrixInverse)
    u.viewToWorld.value.copy(camera.matrixWorld)
    u.sun.value.copy(dir);u.light.value.copy(color);u.haze.value.copy(air)
    u.density.value=density;u.day.value=day
    u.strength.value=beauty?1:.6
    u.fog.value=beauty&&camera instanceof T.PerspectiveCamera?1:0
    this.quad.render(renderer)
  }
  dispose(){this.material.dispose();this.target.dispose();this.quad.dispose()}
}
