// Three.js is supplied by the map iframe. Geometry, depth and reflections
// remain part of the host scene and are restored when leaving play mode.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const sampling=`
uniform sampler2D fieldGrid;
uniform sampler2D fieldWind;
uniform vec4 fieldBounds;
uniform float fieldTime;
vec2 fieldUV(vec2 p){return (p-fieldBounds.xy)*fieldBounds.z+vec2(fieldBounds.w*.5);}
vec4 fieldAt(vec2 p){
  vec2 uv=fieldUV(p);
  vec2 edge=min(uv,1.-uv);
  float mask=smoothstep(0.,.08,min(edge.x,edge.y));
  vec4 raw=texture2D(fieldGrid,uv);
  return vec4((raw.rgb*255.-128.)*vec3(.0007,.004,.004),raw.a)*mask;
}
`
const waterNormal=`
vec2 waveSlope(vec2 p){
  float h=fieldBounds.w/fieldBounds.z;
  vec2 dx=vec2(h,0.);
  return vec2(fieldAt(p+dx).r-fieldAt(p-dx).r,
              fieldAt(p+dx.yx).r-fieldAt(p-dx.yx).r)/(2.*h);
}
`

function bend(shader,meadow){
  shader.vertexShader=sampling+shader.vertexShader.replace('#include <project_vertex>',`
    mat4 fieldBasis=modelMatrix;
    #ifdef USE_INSTANCING
      fieldBasis*=instanceMatrix;
    #endif
    vec3 fieldWorld=(fieldBasis*vec4(position,1.)).xyz;
    vec2 fieldRoot=${meadow?'fieldWorld.xz':'mix(fieldBasis[3].xz,fieldWorld.xz,.48)'};
    vec4 fieldValue=fieldAt(fieldRoot);
    float fieldLift=${meadow?'sway.x':'max(0.,position.y)*length(fieldBasis[1].xyz)'};
    vec2 breeze=(texture2D(fieldWind,clamp(fieldUV(fieldRoot),0.,1.)).rg*255.-128.)*.1;
    float leafWiggle=.82+.16*sin(fieldTime*2.6+dot(fieldRoot,vec2(.8,1.1)));
    vec2 tangent=breeze*.036*leafWiggle+fieldValue.gb*${meadow?'1.85':'1.3'};
    float reach=length(tangent);
    tangent*=min(1.,.92/max(.001,reach));
    vec3 push=fieldLift*vec3(tangent.x,sqrt(max(.01,1.-dot(tangent,tangent)))-1.,tangent.y);
    transformed+=vec3(dot(push,fieldBasis[0].xyz)/max(.0001,dot(fieldBasis[0].xyz,fieldBasis[0].xyz)),
        dot(push,fieldBasis[1].xyz)/max(.0001,dot(fieldBasis[1].xyz,fieldBasis[1].xyz)),
        dot(push,fieldBasis[2].xyz)/max(.0001,dot(fieldBasis[2].xyz,fieldBasis[2].xyz)));
    #include <project_vertex>`)
  if(meadow&&shader.uniforms.strength)shader.uniforms.strength={value:0}
  if(shader.uniforms.flowerStrength)shader.uniforms.flowerStrength={value:0}
}

function distort(shader){
  if(shader.fragmentShader.includes('varying vec3 vWorld;')){
    // Existing planar reflector: keep its matrix, reflection pass and haze.
    shader.fragmentShader=sampling+waterNormal+shader.fragmentShader.replace(
      'vec3 normal=normalize(vec3(d.x*.16,1.,d.y*.3));',`
      vec2 slope=waveSlope(p);
      d-=slope*1.75;
      vec3 normal=normalize(vec3(d.x*.16-slope.x,1.,d.y*.3-slope.y));`)
      .replace('vec3 light=mix(base,reflection,fresnel)+highlight*glitter*2.3;',
        'vec3 light=mix(base,reflection,fresnel)+highlight*(glitter*2.3+min(.4,length(slope)*1.85));')
  }else{
    // Temporary standard water meshes can use the same field.
    shader.vertexShader='varying vec2 rippleXZ;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      rippleXZ=(modelMatrix*vec4(transformed,1.)).xz;
      #include <project_vertex>`)
    shader.fragmentShader=sampling+waterNormal+'varying vec2 rippleXZ;\n'+shader.fragmentShader
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        vec2 slope=waveSlope(rippleXZ);
        normal=normalize(normal+mat3(viewMatrix)*vec3(-slope.x,0.,-slope.y));
        diffuseColor.rgb+=min(.35,1.7*length(slope));`)
  }
}

function dampen(shader){
  shader.vertexShader='varying vec2 contactXZ;\n'+shader.vertexShader.replace('#include <project_vertex>',`
    contactXZ=(modelMatrix*vec4(transformed,1.)).xz;
    #include <project_vertex>`)
  shader.fragmentShader=sampling+'varying vec2 contactXZ;\n'+shader.fragmentShader
    .replace('#include <color_fragment>',`#include <color_fragment>
      float localWet=fieldAt(contactXZ).a;
      diffuseColor.rgb*=1.-.38*localWet;`)
    .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,.25,.83*localWet);`)
}

function texture(T,n){
  const t=new T.DataTexture(new Uint8Array(n*n*4),n,n)
  t.generateMipmaps=false
  t.magFilter=t.minFilter=T.LinearFilter
  return t
}

function instanceSet(T,parent,geometry,material,count){
  const obj=new T.InstancedMesh(geometry,material,Math.max(1,count))
  obj.count=0
  obj.instanceMatrix.setUsage(T.DynamicDrawUsage)
  obj.frustumCulled=false
  parent.add(obj)
  return obj
}

export function createFieldView(stage,options={}){
  const {THREE:T,scene}=stage
  const surface=options.surface??stage.surface??stage.ground
  const engine=options.createField({...options,surface,waterAt:options.waterAt??stage.waterAt,
    wind:options.wind??[3*(stage.wind??.45),0]})
  const {size}=engine.grid(),n=17
  const interaction=texture(T,size),wind=texture(T,n)
  const common={fieldBounds:{value:new T.Vector4()},fieldGrid:{value:interaction},
    fieldTime:{value:0},fieldWind:{value:wind}}
  const original=new Map(),meshes=new Map(),depths=[]
  const counts={meadow:0,shrub:0,water:0,terrain:0}
  function patch(mat,kind){
    if(original.has(mat))return
    const previous=mat.onBeforeCompile,key=mat.customProgramCacheKey
    const source=mat.customProgramCacheKey()
    original.set(mat,{previous,key})
    mat.onBeforeCompile=function(shader,renderer){
      previous.call(this,shader,renderer)
      Object.assign(shader.uniforms,common)
      if(kind==='water')distort(shader)
      else if(kind==='terrain')dampen(shader)
      else bend(shader,kind==='meadow')
    }
    mat.customProgramCacheKey=()=>source+'|contact-'+kind
    mat.needsUpdate=true
  }
  function bind(mesh){
    if(!mesh.isMesh||meshes.has(mesh))return
    const data=mesh.userData
    const shrub=mesh.isInstancedMesh&&(data.vegetation||mesh.material?.name==='wildflower'||
      stage.vegetationIds?.has(data.ids?.[0])||/^\["(?:underbrush|shrub|fern|weed|lilac|flower)"/.test(mesh.name))
    const kind=data.water?'water':data.terrain?'terrain':
      mesh.geometry.attributes.sway?.itemSize===4?'meadow':shrub?'shrub':null
    if(!kind)return
    meshes.set(mesh,kind)
    counts[kind]++
    for(const m of [].concat(mesh.material))patch(m,kind)
    if(kind==='shrub'&&mesh.castShadow){
      if(!mesh.customDepthMaterial){
        const depth=mesh.customDepthMaterial=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,
          map:mesh.material.map,alphaTest:mesh.material.alphaTest,side:mesh.material.side})
        depths.push([mesh,depth])
      }
      patch(mesh.customDepthMaterial,'shrub')
    }
  }
  const refresh=()=>scene.traverse(bind)
  refresh()
  const group=new T.Group()
  group.name='接触水珠与足迹'
  scene.add(group)
  const droplets=instanceSet(T,group,new T.IcosahedronGeometry(1,0),
    new T.MeshStandardMaterial({roughness:.12,color:0xc7f7ff,transparent:true,opacity:.84,depthWrite:false}),engine.limits.particles)
  // Two pads per print. World-space geometry keeps perspective, occlusion and inclination.
  const prints=instanceSet(T,group,new T.CircleGeometry(1,12).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({transparent:true,opacity:.38,color:0x281c12,depthWrite:false,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}),engine.limits.marks*2)
  const skip=new Set(options.skipMarks??['sand','snow'])
  const tmp=new T.Object3D(),up=new T.Vector3(0,1,0),normal=new T.Vector3(),axis=new T.Quaternion()
  const byte=value=>clamp(Math.round(value),0,255)
  let y=0,disposed=false
  function step(dt,input={}){
    y=input.focus?.y??input.actors?.[0]?.y??y
    return engine.step(dt,input)
  }
  function draw(){
    const g=engine.grid()
    const {size,cell,originX,originZ}=g
    common.fieldBounds.value.set(originX,originZ,1/(size*cell),1/size)
    common.fieldTime.value=g.seconds
    const data=interaction.image.data
    for(let i=0,j=0;i<size*size;i++){
      data[j++]=byte(128+g.height[i]/.0007)
      data[j++]=byte(128+250*g.bendX[i])
      data[j++]=byte(128+250*g.bendZ[i])
      data[j++]=byte(255*Math.max(g.humidity,g.wet[i]))
    }
    interaction.needsUpdate=true
    const weather=wind.image.data
    for(let j=0,k=0;j<n;j++)for(let i=0;i<n;i++,k+=4){
      const w=engine.windAt(originX+((i+.5)*size/n-.5)*cell,y+.6,originZ+((j+.5)*size/n-.5)*cell)
      weather[k]=byte(128+10*w.x);weather[k+1]=byte(128+10*w.z)
    }
    wind.needsUpdate=true
    droplets.count=prints.count=0
    tmp.quaternion.identity()
    for(const p of g.particles){
      tmp.position.fromArray(p.position)
      const r=p.radius*Math.sqrt(p.opacity)
      tmp.scale.set(r,r*1.55,r)
      tmp.updateMatrix()
      droplets.setMatrixAt(droplets.count++,tmp.matrix)
    }
    if(options.marks!==false)for(const m of g.marks){
      if(m.kind!=='actor'||skip.has(m.material))continue
      const fade=Math.min(1,4*(1-m.age/m.life))
      normal.set(0,1,0)
      const site=surface?.(m.x,m.z,m.y)
      if(skip.has(site?.material??site?.kind))continue
      if(site?.normal?.y>0)normal.copy(site.normal).normalize()
      tmp.quaternion.setFromUnitVectors(up,normal).multiply(axis.setFromAxisAngle(up,m.yaw))
      const pad=(shift,width,length)=>{
        tmp.position.set(m.x,site?.height??site?.y??m.y,m.z).addScaledVector(normal,.006)
        tmp.translateZ(shift)
        tmp.scale.set(width*fade,1,length*fade)
        tmp.updateMatrix()
        prints.setMatrixAt(prints.count++,tmp.matrix)
      }
      pad(-.082,.045,.051);pad(.052,.058,.094)
    }
    for(const mesh of [prints,droplets]){
      mesh.visible=mesh.count>0
      mesh.instanceMatrix.needsUpdate=true
    }
  }
  function dispose(){
    if(disposed)return
    disposed=true
    for(const [mat,{previous,key}] of original){
      mat.onBeforeCompile=previous
      mat.customProgramCacheKey=key
      mat.needsUpdate=true
    }
    for(const [mesh,depth] of depths){
      if(mesh.customDepthMaterial===depth)mesh.customDepthMaterial=undefined
      depth.dispose()
    }
    group.removeFromParent()
    for(const mesh of [prints,droplets]){mesh.geometry.dispose();mesh.material.dispose();mesh.dispose()}
    interaction.dispose()
    wind.dispose()
    original.clear();meshes.clear()
  }
  draw()
  return {...engine,counts,step,draw,refresh,dispose,
    reset(){engine.reset();draw()},restore(snapshot){engine.restore(snapshot);draw()}}
}
