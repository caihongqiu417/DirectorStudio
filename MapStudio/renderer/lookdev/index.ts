import * as T from 'three'
import type { SceneView } from '../set.js'
import { Film } from '../light.js'
import type { Viewport } from '../viewport.js'
import { measureSky } from './sky.js'

export const controls={
  exposure:'保护高光', sky:'天空补光', direct:'主光与阴影',
  reflection:'材质反射', air:'远近雾色', ground:'草丛疏密'
}
export type Layer=keyof typeof controls
export const layers=Object.keys(controls) as Layer[]
export type Look=Partial<Record<Layer,boolean>>
export const complete:Look=Object.freeze(Object.fromEntries(layers.map(k=>[k,true])))

// Refuse an incompatible shader revision instead of silently dropping a layer.
function replace(source:string,token:string,code:string){
  if(!source.includes(token))throw Error('造境画面实验需要重新核对着色器接口 '+token)
  return source.replace(token,code)
}

/** Match Film's depth reconstruction, AO, bloom, ACES and output conversion.
 * Change just the in-scattering term and the linear input to the ACES curve. */
export function filmWithLook(){
  const film=new Film()
  const m=film.material
  m.uniforms.softPeak={value:false}
  m.uniforms.depthAir={value:false}
  m.uniforms.cloudCover={value:0}
  m.uniforms.keyPower={value:0}
  m.fragmentShader='uniform bool softPeak,depthAir; uniform float cloudCover,keyPower;\n'+replace(
    m.fragmentShader,'if(fog>0.){',`
    if(fog>0. && depthAir){
      // Beer-Lambert extinction, distance in metres. Keep the first few
      // metres clear and reduce the forward lobe under cloud or weak sun.
      float up=smoothstep(.01,.55,worldDir.y);
      float tau=dist*density*mix(1.,.46,up);
      float loss=1.-exp(-tau*smoothstep(0.,.86,tau));
      float beam=day*min(1.,keyPower)*(1.-.9*cloudCover);
      float front=pow(alignment,12.)*beam;
      vec3 ambient=haze*mix(.27,.83,day);
      vec3 airLight=mix(ambient,light*.88,front*.67);
      if(texture2D(depthImage,at).r>=1.){
        // Blue overhead, retain the captured horizon colour at grazing angles.
        c*=mix(vec3(1.,.95,.89),vec3(.36,.65,1.07),up);
        c=mix(c,ambient,.13*(1.-up));
        c+=light*(.12*front+pow(alignment,330.)*beam*.7);
      }else{
        // A nearby wall cannot acquire a second sun through the fog.
        c=mix(c,airLight,loss);
      }
    }else if(fog>0.){`)
  m.fragmentShader=replace(m.fragmentShader,'#include <tonemapping_fragment>',`
    if(softPeak){
      // Shape the peak after EV, before the display transform. One scalar
      // per RGB triplet leaves linear channel ratios unchanged. Offset the
      // ACES exposure here so the standard pass still applies it just once.
      vec3 rgb=gl_FragColor.rgb;
      float peak=max(rgb.r,max(rgb.g,rgb.b))*toneMappingExposure;
      float excess=max(0.,peak-.64);
      float roll=excess/(1.+excess/2.05);
      float lift=1.+.34*(1.-smoothstep(.015,.32,peak));
      gl_FragColor.rgb*=lift*(1.-(excess-roll)/max(peak,.00001));
    }
    // ACES may still clip a single display primary on very colourful
    // surfaces. Transition to Three's neutral shoulder for those highlights.
    vec3 beforeTone=gl_FragColor.rgb;
    #include <tonemapping_fragment>
    if(softPeak){
      float top=max(gl_FragColor.r,max(gl_FragColor.g,gl_FragColor.b));
      float bottom=min(gl_FragColor.r,min(gl_FragColor.g,gl_FragColor.b));
      float risk=smoothstep(.79,.99,top)*smoothstep(.20,.72,top-bottom);
      gl_FragColor.rgb=mix(gl_FragColor.rgb,NeutralToneMapping(beforeTone),risk);
    }`)
  // The stock spiral deliberately jitters AO, but also used this phase to
  // gather HDR sky across foreground silhouettes. Separate the kernels.
  m.fragmentShader=replace(m.fragmentShader,'vec3 glow=vec3(0.);',`
    vec3 glow=vec3(0.);
    vec2 bloomTap=vec2(1.,0.);
    float surfaceDepth=texture2D(depthImage,at).r;`)
  m.fragmentShader=replace(m.fragmentShader,
    'vec3 br=texture2D(image,at+delta*(.002+.019*u*u)).rgb;',`
    bloomTap=mat2(-.737,.675,-.675,-.737)*bloomTap;
    vec2 offset=depthAir?bloomTap*vec2(pitch.x/pitch.y,1.):delta;
    vec2 tap=at+offset*(.002+.019*u*u);
    vec3 br=texture2D(image,tap).rgb;
    if(depthAir && surfaceDepth<1.){
      // Perspective depth is affine in inverse axial distance. A sample
      // far behind the visible surface should not light the near object.
      float ratio=(1.-texture2D(depthImage,tap).r)/max(.000001,1.-surfaceDepth);
      br*=smoothstep(.18,.74,ratio);
    }`)
  return film
}

/** A clone retains the original terrain and grass hooks, including their
 * root texture and clock. No assets, export geometry or ID buffers change. */
function variant(src:T.MeshStandardMaterial,grass:boolean,wet:number){
  const mat=src.clone()
  const key=src.customProgramCacheKey()
  mat.customProgramCacheKey=()=>key+(grass?'|swath-v1':'|reflect-v1')
  mat.onBeforeCompile=(shader,gl)=>{
    src.onBeforeCompile(shader,gl)
    if(grass){
      shader.vertexShader=replace(shader.vertexShader,'leafTip=smoothstep',`
        // Shared root coordinates in metres. A broad 7–13 m growth field,
        // then smaller groups. Shorten shoots only, never move root points
        // or extend their original lateral clearance envelope.
        float clump=sin(dot(centre,vec2(.43,.32))+.73*sin(centre.y*.81))
                   +.56*sin(dot(centre,vec2(-.7,.6)));
        float tall=smoothstep(-1.1,.89,clump);
        float tuft=.5+.5*sin(dot(centre,vec2(2.42,1.35))+layer*2.4);
        float keep=mix(.34+.22*tuft,.86+.14*tuft,tall);
        transformed.y-=flex*(1.-keep);
        vColor.rgb*=mix(vec3(.81,.68,.50),vec3(.84,1.05,.92),tall)
                   *mix(.81,1.07,smoothstep(.01,.28,flex));
        leafTip=smoothstep`)
    }else{
      shader.uniforms.surfaceWet={value:wet}
      shader.fragmentShader='uniform float surfaceWet;\n'+replace(
        shader.fragmentShader,'#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        // The palette already multiplies the ORM by the wet roughness.
        // Prevent double polishing rough dielectric pores. Keep metal/glass.
        #ifdef USE_ROUGHNESSMAP
          float porous=1.-smoothstep(.08,.3,metalness);
          float floorR=mix(.49,.29,surfaceWet);
          roughnessFactor=mix(roughnessFactor,max(floorR,roughnessFactor),porous);
        #endif`)
      shader.fragmentShader=replace(shader.fragmentShader,'#include <aomap_fragment>',`
        #include <aomap_fragment>
        // Only specular environment response. Do not lift ambient diffuse.
        reflectedLight.indirectSpecular*=mix(.62+surfaceWet*.28,1.46,
          max(metalnessFactor,1.-smoothstep(.19,.5,roughnessFactor)));`)
    }
  }
  return mat
}

function prepare(s:SceneView){
  const changes:{mesh:T.Mesh,layer:Layer,material:T.Material,original:T.Material}[]=[]
  const variants=new Map<T.MeshStandardMaterial,T.MeshStandardMaterial>()
  s.root.traverse(mesh=>{
    if(!(mesh instanceof T.Mesh)||!(mesh.material instanceof T.MeshStandardMaterial))return
    const src=mesh.material
    const grass=!!mesh.userData.detail && mesh.geometry.getAttribute('sway')?.itemSize===4
    if(!grass&&!src.userData.materialId)return
    if(!variants.has(src))variants.set(src,variant(src,grass,s.site.world.sky.wet))
    changes.push({mesh,layer:grass?'ground':'reflection',material:variants.get(src)!,original:src})
  })
  return {changes,dispose:()=>variants.forEach(m=>m.dispose())}
}

/** Own one instance per viewport. All overrides last for one synchronous
 * beauty render. Replacing the scene or uninstalling releases the variants. */
export function installLook(view:Pick<Viewport,'film'|'active'>,initial:Look=complete){
  const base=view.film, render=base.render, upgraded=filmWithLook()
  let options={...initial},last:SceneView|undefined,prepared:ReturnType<typeof prepare>|undefined
  const draw:Film['render']=function(gl,scene,camera,l,beauty){
    const s=view.active
    if(last!==s){
      prepared?.dispose()
      last=s
      prepared=undefined
    }
    if(!s||s.blank||s.scene!==scene||!beauty||!(camera instanceof T.PerspectiveCamera)
        ||!layers.some(k=>options[k]))return render.call(base,gl,scene,camera,l,beauty)
    prepared??=prepare(s)
    const {sky}=s.site.world
    const {sun,fill,day,dir}=l
    const power=sun.intensity,radius=sun.shadow.radius,fillPower=fill.intensity
    const color=fill.color.clone(),bounce=fill.groundColor.clone()
    const rotation=scene.backgroundRotation.y,envRotation=scene.environmentRotation.y
    const env=scene.environmentIntensity
    const u=upgraded.material.uniforms
    u.softPeak.value=!!options.exposure
    u.depthAir.value=!!options.air
    u.cloudCover.value=sky.cloud
    u.keyPower.value=sky.sun
    try{
      if(options.sky){
        fill.color.lerp(new T.Color(0xb1ceff),.45*(1-sky.cloud))
        fill.groundColor.lerp(new T.Color(0xd2b38e),.48)
        // A grazing key contributes little to horizontal receivers. Return
        // some of that light as broad sky/ground bounce, including on turns.
        const grazing=1-T.MathUtils.smoothstep(dir.y,.12,.55)
        fill.intensity*=1+day*(.47-.22*sky.cloud+grazing*.52)
        if(scene.background instanceof T.DataTexture){
          const {azimuth,mean}=measureSky(scene.background)
          if(azimuth!==null)scene.backgroundRotation.y=scene.environmentRotation.y=Math.atan2(dir.x,dir.z)-azimuth
          // Equalise diffuse levels across HDRIs, retaining the sky tint.
          scene.environmentIntensity*=T.MathUtils.clamp(.64/Math.max(.1,mean),.67,1.14)
        }
      }
      if(options.direct){
        sun.intensity*=1+.21*day*(1-sky.cloud)
        sun.shadow.radius=1.1+2.25*sky.cloud
      }
      for(const item of prepared.changes)if(options[item.layer])item.mesh.material=item.material
      upgraded.render(gl,scene,camera,l,true)
    }finally{
      for(const item of prepared.changes)if(options[item.layer])item.mesh.material=item.original
      sun.intensity=power
      sun.shadow.radius=radius
      fill.color.copy(color)
      fill.groundColor.copy(bounce)
      fill.intensity=fillPower
      scene.backgroundRotation.y=rotation
      scene.environmentRotation.y=envRotation
      scene.environmentIntensity=env
    }
  }
  base.render=draw
  return {
    set(next:Look){options={...next}},
    dispose(){
      if(base.render===draw)base.render=render
      prepared?.dispose()
      prepared=undefined
      last=undefined
      upgraded.dispose()
    }
  }
}
