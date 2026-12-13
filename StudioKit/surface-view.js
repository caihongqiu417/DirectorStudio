// Tint the actual terrain and paths, including the terrain material reused
// by refined footprint triangles. No plane competes with their depth.
const modes=['auto','snow','ice','sand','mud','soil','grass','stone','wet']
const effects=['gust','snow','ice','wet','dry','dust','wave','leaves','melt']
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const count=8
const shaderHeader=`
varying vec3 trialWorld;
uniform vec4 trialWeather;
uniform vec3 trialCenter;
uniform vec4 trialZones[8],trialFX[8];
uniform int trialCount;
uniform sampler2D trialCover;
uniform sampler2D trialTracks;
uniform vec3 trackCenter;
float trialHash(vec2 q){
  vec3 v=fract(vec3(q.xyx)*vec3(.1031,.1137,.13787));
  v+=dot(v,v.yzx+31.23);
  return fract((v.x+v.y)*v.z);
}
float trialNoise(vec2 q){
  vec2 p=floor(q),f=fract(q);
  f=f*f*(3.-2.*f);
  return mix(mix(trialHash(p),trialHash(p+vec2(1.,0.)),f.x),
    mix(trialHash(p+vec2(0.,1.)),trialHash(p+1.),f.x),f.y);
}
float trialSelect(float k,float code){return 1.-step(.45,abs(k-code));}
`
const response=`
  vec2 xzTrial=trialWorld.xz;
  vec3 trialN=normalize(cross(dFdx(trialWorld),dFdy(trialWorld)));
  float facingTrial=smoothstep(.5,.92,abs(trialN.y));
  vec2 trackUV=(xzTrial-trackCenter.xy)/20.+.5;
  vec2 trackData=texture2D(trialTracks,trackUV).rg;
  float nearTrack=1.-smoothstep(8.9,9.95,max(abs(xzTrial.x-trackCenter.x),abs(xzTrial.y-trackCenter.y)));
  float trackLayer=nearTrack*facingTrial*(1.-smoothstep(.26,.56,abs(trialWorld.y-trackCenter.z-(trackData.g*255.-128.)*.06)));
  float depression=clamp((trackData.r*255.-64.)/191.,0.,1.)*trackLayer;
  float lip=clamp((64.-trackData.r*255.)/64.,0.,1.)*trackLayer;
  float coverageTrial=1.-smoothstep(22.,32.,distance(xzTrial,trialCenter.xy));
  float weatherWet=trialWeather.x;
  float trialMode=trialWeather.z;
  vec4 coverTrial=texture2D(trialCover,(xzTrial-trialCenter.xy)/48.+.5);
  float snowTrial=max(max(trialWeather.y*.94,trialSelect(trialMode,1.)),coverTrial.r*coverageTrial);
  float iceTrial=max(trialSelect(trialMode,2.),coverTrial.g*coverageTrial);
  float sandTrial=max(trialSelect(trialMode,3.),coverTrial.b*coverageTrial);
  float mudTrial=max(trialSelect(trialMode,4.),coverTrial.a*coverageTrial);
  float waveTrial=0.;
  float grainTrial=trialNoise(xzTrial*33.);
  float cloudTrial=.67*trialNoise(xzTrial*.95)+.33*trialNoise(xzTrial*4.7);
  for(int iz=0;iz<8;iz++){
    if(iz>=trialCount)break;
    vec4 zone=trialZones[iz], fx=trialFX[iz];
    float rad=max(.06,zone.z), d=distance(xzTrial,zone.xy)/rad;
    float edge=1.-smoothstep(.44,1.04,d+(cloudTrial-.5)*.26);
    float power=clamp(zone.w,0.,1.)*(1.-smoothstep(.7,2.1,abs(trialWorld.y-fx.w)));
    float u=fx.y/max(.01,fx.z);
    float q=edge*power;
    if(fx.x==1.)snowTrial=mix(snowTrial,1.,q);
    if(fx.x==2.)iceTrial=mix(iceTrial,1.,q);
    if(fx.x==3.)weatherWet=mix(weatherWet,1.,q);
    if(fx.x==4.){weatherWet*=1.-q;mudTrial*=1.-q;}
    if(fx.x==5.)sandTrial=mix(sandTrial,1.,q*.52);
    if(fx.x==8.){snowTrial*=1.-q;iceTrial*=1.-q;weatherWet=mix(weatherWet,1.,q);}
    if(fx.x==6.)waveTrial+=power*(1.-smoothstep(.015,.072,abs(d-u)))*(1.-u);
  }
  float strengthTrial=facingTrial*coverageTrial;
  float wetTrial=clamp(max(weatherWet,mudTrial*.9),0.,1.)*strengthTrial;
  float lightTrial=dot(diffuseColor.rgb,vec3(.24,.64,.12));
  float grainFactor=(.77+.32*cloudTrial+.11*grainTrial)*(.75+.65*sqrt(max(0.,lightTrial)));
  vec3 baseTrial=diffuseColor.rgb;
  baseTrial=mix(baseTrial,vec3(.29,.15,.068)*grainFactor,trialSelect(trialMode,5.)*.86);
  baseTrial=mix(baseTrial,vec3(.11,.265,.052)*grainFactor,trialSelect(trialMode,6.)*.88);
  baseTrial=mix(baseTrial,vec3(.27,.28,.29)*grainFactor,trialSelect(trialMode,7.)*.9);
  baseTrial=mix(baseTrial,vec3(.73,.48,.225)*grainFactor,sandTrial*.94);
  baseTrial=mix(baseTrial,vec3(.153,.071,.035)*grainFactor,mudTrial*.94);
  baseTrial*=1.-weatherWet*.35;
  float snowWeight=smoothstep(.0,.94,snowTrial*(.82+.48*cloudTrial));
  baseTrial=mix(baseTrial,vec3(.8,.9,1.)*(.86+.14*grainTrial)*(.86+.31*lightTrial),snowWeight*.96);
  vec3 frost=vec3(.31,.54,.69)*(.74+.37*cloudTrial+.14*grainTrial);
  baseTrial=mix(baseTrial,frost,iceTrial*.86);
  diffuseColor.rgb=mix(diffuseColor.rgb,baseTrial,strengthTrial)+waveTrial*vec3(.29,.41,.45);
  vec3 pressed=mix(vec3(.19,.135,.105),vec3(.086,.135,.23),snowWeight);
  float tread=smoothstep(.035,.68,depression);
  diffuseColor.rgb*=mix(vec3(1.),pressed,tread);
  diffuseColor.rgb+=lip*mix(vec3(.085,.059,.032),vec3(.15,.19,.23),snowWeight);
`

// Restrict path edits to per-mesh material copies. Palettes also supply
// walls, props and roofs which must not inherit the ground override.
export function createSurfaceView(stage,{surface=stage.surface,windAt}={}){
  const {THREE:T,scene}=stage
  const tex=new T.DataTexture(new Uint8Array(24*24*4),24,24)
  tex.minFilter=tex.magFilter=T.LinearFilter
  const zones=Array.from({length:count},()=>new T.Vector4())
  const fx=zones.map(()=>new T.Vector4())
  // Signed relief atlas on the visible surface, including stone paving
  // above terrain. Green stores elevation to separate bridges and underpasses.
  const side=1024,pitch=20/side
  const data=new Uint8Array(side*side*2)
  const tracks=new T.DataTexture(data,side,side,T.RGFormat)
  tracks.minFilter=tracks.magFilter=T.LinearFilter
  const trackCenter=new T.Vector3()
  let trackTimer=0,latest=null,hadPrints=false
  function pressure(player,prints,profile,dt){
    trackTimer-=dt
    if(!prints.length&&!hadPrints)return
    if(prints.length&&latest===prints.at(-1)&&trackTimer>0)return
    latest=prints.at(-1)
    trackTimer=.095
    hadPrints=!!prints.length
    trackCenter.set(Math.round(player.x),Math.round(player.z),Math.round(player.y))
    data.fill(64)
    const left=trackCenter.x-10,back=trackCenter.y-10
    for(const m of prints.slice(-96)){
      const r=m.extent??.2
      const x0=Math.max(0,Math.floor((m.x-r-left)/pitch)),x1=Math.min(side-1,Math.ceil((m.x+r-left)/pitch))
      const z0=Math.max(0,Math.floor((m.z-r-back)/pitch)),z1=Math.min(side-1,Math.ceil((m.z+r-back)/pitch))
      if(x1<x0||z1<z0)continue
      const h=clamp(Math.round(128+(m.y-trackCenter.z)/.06),0,255)
      const fade=clamp(m.depth/Math.max(.001,m.initial??m.depth))**.64
      for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
        const x=left+(i+.5)*pitch,z=back+(j+.5)*pitch
        const dx=x-m.x,dz=z-m.z
        let value
        if(profile)value=profile(m,x,z)
        else if(m.kind==='foot'){
          const v=dx*m.s+dz*m.c,u=dx*m.c-dz*m.s
          const q=Math.hypot(u,v-clamp(v,-.079,.079))/(v<0?.056:.066)
          value=-clamp((1.13-q)*2.4)+m.rim*clamp(1-Math.abs(q-1.32)*2.6)
        }else if(m.kind==='drag'){
          const t=clamp((dx*m.dx+dz*m.dz)*m.invLength2)
          value=-clamp(1-Math.hypot(dx-t*m.dx,dz-t*m.dz)/.069)
        }else value=-clamp(1-Math.hypot(dx,dz)/r)
        if(!value)continue
        const k=2*(j*side+i)
        const pressure=clamp(Math.round(64-value*fade*191),0,255)
        if(pressure>64?pressure>data[k]:data[k]<=64&&pressure<data[k]){
          data[k]=pressure
          data[k+1]=h
        }
      }
    }
    tracks.needsUpdate=true
  }
  const u={trialTracks:{value:tracks},trackCenter:{value:trackCenter},trialCover:{value:tex},trialCenter:{value:new T.Vector3()},trialWeather:{value:new T.Vector4()},
    trialZones:{value:zones},trialFX:{value:fx},trialCount:{value:0}}
  const clean=[]
  const excluded=new Set(stage.attachments?.map(a=>a.id)??[])
  function hook(mat){
    const before=mat.onBeforeCompile,key=mat.customProgramCacheKey,cache=key.call(mat)
    mat.onBeforeCompile=function(s,r){
      before.call(this,s,r)
      Object.assign(s.uniforms,u)
      s.vertexShader='varying vec3 trialWorld;\n'+s.vertexShader.replace('#include <project_vertex>',`
        trialWorld=(modelMatrix*vec4(transformed,1.)).xyz;
        #include <project_vertex>`)
      s.fragmentShader=shaderHeader+s.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\n'+response)
        .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
          roughnessFactor=mix(roughnessFactor,.2,wetTrial*(.51+.47*cloudTrial));
          roughnessFactor=mix(roughnessFactor,.89,snowTrial*strengthTrial);
          roughnessFactor=mix(roughnessFactor,.105,iceTrial*strengthTrial);`)
    }
    mat.customProgramCacheKey=()=>cache+'|trial-v1'
    mat.needsUpdate=true
    clean.push(()=>{mat.onBeforeCompile=before;mat.customProgramCacheKey=key;mat.needsUpdate=true})
  }
  scene.traverse(mesh=>{
    if(!mesh.isMesh||mesh.isInstancedMesh||mesh.userData.water)return
    if(mesh.userData.terrain&&mesh.material.isMeshStandardMaterial){hook(mesh.material);return}
    let root=mesh
    while(root.parent&&!root.userData.id)root=root.parent
    if(!stage.attachments||!root.userData.id||excluded.has(root.userData.id)||root.userData.water)return
    const original=mesh.material
    const own=[].concat(original).map(m=>{
      if(!m.isMeshStandardMaterial)return m
      const copy=m.clone()
      copy.onBeforeCompile=m.onBeforeCompile
      copy.customProgramCacheKey=m.customProgramCacheKey
      hook(copy)
      return copy
    })
    mesh.material=Array.isArray(original)?own:own[0]
    clean.push(()=>{mesh.material=original;own.forEach((m,i)=>{if(m!==[].concat(original)[i])m.dispose()})})
  })

  // Only short-lived local gusts emit particles here. Atmospheric weather
  // belongs to wind-view. All instances are depth-tested in the host scene.
  const geometry=new T.OctahedronGeometry(1)
  const material=new T.MeshStandardMaterial({roughness:.92,transparent:true,opacity:.84,depthWrite:false})
  const fragments=new T.InstancedMesh(geometry,material,128)
  fragments.count=0
  fragments.frustumCulled=false
  fragments.name='地表扰动'
  scene.add(fragments)
  const o=new T.Object3D(),color=new T.Color()
  const candidates=new Map()
  function cloud(z,power){
    const leaf=z.effect==='leaves'||z.effect==='gust'
    let rays=candidates.get(z.id)
    if(!rays){
      rays=[]
      for(let i=0;i<(leaf?14:11);i++){
        const a=2.39996*(i+z.id),d=z.radius*(.27+.64*((i*7)%13)/13)
        const dx=Math.cos(a)*d,dz=Math.sin(a)*d
        const sample=surface?.(z.x,z.z,z.y)
        const y=sample?.height??z.y
        const end=stage.sight?.(z.x,z.z,dx,dz,y)
        if(end&&Math.hypot(end.x-z.x-dx,end.z-z.z-dz)>.09)continue
        const floor=surface?.(z.x+dx,z.z+dz,y)?.height??y
        if(Math.abs(floor-y)>.58)continue
        rays.push({a,d,dx,dz,y,floor,i})
      }
      candidates.set(z.id,rays)
    }
    const wind=windAt?.(z.x,z.y,z.z)
    for(const {a,dx,dz,y,floor,i} of rays){
      if(fragments.count===128)return
      const t=clamp((z.age-.012*i)/Math.min(z.duration,.78+.034*i))
      if(!t||t>=1)continue
      const rise=Math.sin(Math.PI*t)
      const size=(leaf?.045:.027)*rise*power
      const trail=Math.min(.1,z.radius*.04)*rise
      o.position.set(z.x+dx*t+trail*clamp(wind?.x??0,-1,1),
        y+(floor-y)*t+rise*(leaf?.33+.031*i:.21+.018*i),z.z+dz*t+trail*clamp(wind?.z??0,-1,1))
      o.rotation.set(a+9*t,8*t,a-4*t)
      o.scale.set(size,leaf?size*.44:size,leaf?size*.09:size*.78)
      o.updateMatrix()
      fragments.setMatrixAt(fragments.count,o.matrix)
      fragments.setColorAt(fragments.count++,color.setHex(leaf?(i%2?0xd38832:0x9d8b37):0xb68b63))
    }
  }
  let frame=0,disposed=false
  function reset(){
    frame=0
    hadPrints=false;latest=null;trackTimer=0
    data.fill(64);tracks.needsUpdate=true
    candidates.clear()
    fragments.count=u.trialCount.value=0
    u.trialWeather.value.set(0,0,0,0)
    tex.image.data.fill(0);tex.needsUpdate=true
  }
  function draw(dt,{player,weather={},zones:active=[],config={},prints=[],profile}){
    if(disposed||!player)return
    pressure(player,prints,profile,dt)
    const mode=Math.max(0,modes.indexOf(config.surface))
    const center=u.trialCenter.value
    const x=4*Math.round(player.x/4),z=4*Math.round(player.z/4)
    if(center.x!==x||center.y!==z||mode!==u.trialWeather.value.z){
      tex.image.data.fill(0)
      frame=0
    }
    center.set(x,z,player.y)
    u.trialWeather.value.set(clamp(weather.rain??0),clamp(weather.snow??0),mode,0)
    // Re-evaluate one strip per frame. Weather and skill zones are immediate.
    const data=tex.image.data
    if(surface)for(let i=0;i<24;i++){
      const k=(frame%24)*24+i
      const sample=mode===0?surface(x+2*i-23,z+2*(frame%24)-23,player.y):undefined
      for(let m=0;m<4;m++)data[4*k+m]=sample?.material===modes[m+1]?255:0
    }
    frame++;tex.needsUpdate=true
    fragments.count=0
    const visible=active.filter(v=>v.age>=0&&v.age<v.duration&&v.radius>0&&effects.includes(v.effect)&&
        Math.hypot(v.x-player.x,v.z-player.z)<v.radius+28).slice(-count)
    for(const id of candidates.keys())if(!visible.some(v=>v.id===id))candidates.delete(id)
    u.trialCount.value=visible.length
    visible.forEach((zone,i)=>{
      const {x,y,z,radius,age,duration,strength=1,effect}=zone
      const power=clamp(strength)*clamp(age/.09)*clamp((duration-age)/.27)
      zones[i].set(x,z,radius,power)
      fx[i].set(effects.indexOf(effect),age,duration,y)
      if(['dust','gust','leaves'].includes(effect))cloud(zone,power)
    })
    fragments.visible=fragments.count>0
    if(fragments.visible){
      fragments.instanceMatrix.needsUpdate=true
      fragments.instanceColor.needsUpdate=true
    }
  }
  function dispose(){
    if(disposed)return
    disposed=true
    reset()
    for(const fn of clean.reverse())fn()
    fragments.removeFromParent();fragments.dispose()
    geometry.dispose();material.dispose();tex.dispose();tracks.dispose()
  }
  reset()
  return {draw,reset,dispose}
}
