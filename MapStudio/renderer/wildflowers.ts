import * as T from 'three'
import type {Wildflower} from '../sdk/library.js'
import {rng} from '../sdk/geometry.js'
import type {Part} from './library.js'

// Share this function with ID, normal and depth passes. The two waves have
// the same world-space phase and handedness as meadow.ts. Yawing an instance
// must not reverse the wind. A single lean per clump keeps every leaf attached.
export const flowerWind=`
vec3 bendFlower(vec3 p,mat4 localToWorld,float time,float wind){
  vec2 root=localToWorld[3].xz;
  float gust=sin(dot(root,vec2(.52,.37))+time*1.55);
  float ripple=sin(dot(root,vec2(2.9,-1.6))+time*3.7);
  vec2 wave=.32*wind*vec2(.14+.094*gust+.043*ripple,.042*ripple);
  vec3 horizontal=vec3(wave.x,0.,wave.y);
  vec2 tilt=vec2(dot(horizontal,normalize(localToWorld[0].xyz)),
                 dot(horizontal,normalize(localToWorld[2].xyz)));
  return p+max(0.,p.y)*vec3(tilt.x,-.5*dot(tilt,tilt),tilt.y);
}
`

function windShader(s:T.WebGLProgramParametersWithUniforms,clock:T.IUniform<number>,wind:number){
  s.uniforms.flowerTime=clock
  s.uniforms.flowerStrength={value:Math.min(1,Math.max(0,wind))}
  s.vertexShader='uniform float flowerTime,flowerStrength;\n'+flowerWind+s.vertexShader.replace('#include <begin_vertex>',`
    mat4 flowerBasis=modelMatrix;
    #ifdef USE_INSTANCING
      flowerBasis*=instanceMatrix;
    #endif
    vec3 transformed=bendFlower(position,flowerBasis,flowerTime,flowerStrength);`)
}

/** Share one instance per wind/clock pair on the directional shadow pass. */
export function flowerDepth(clock:T.IUniform<number>,wind:number):T.MeshDepthMaterial{
  const depth=new T.MeshDepthMaterial({name:'wildflower-depth',depthPacking:T.RGBADepthPacking,side:T.DoubleSide})
  depth.customProgramCacheKey=()=> 'zaojing-wildflower-depth'
  depth.onBeforeCompile=s=>windShader(s,clock,wind)
  return depth
}

/** A clump bends by an affine shear about its base. Query the original
 * triangles in that space without rewriting a shared prototype or touching
 * the instance buffer consumed by the GPU and the exchange writer. */
export function bindFlowerPicking(mesh:T.InstancedMesh,clock:T.IUniform<number>,wind:number){
  const strength=Math.min(1,Math.max(0,wind))
  if(!strength){mesh.raycast=T.InstancedMesh.prototype.raycast;return}
  const proxy=new T.Mesh(mesh.geometry,mesh.material)
  const instance=new T.Matrix4(),shear=new T.Matrix4(),normal=new T.Matrix3()
  const bounds=new T.Sphere()
  mesh.raycast=(raycaster,hits)=>{
    const g=mesh.geometry
    if(!g.boundingSphere)g.computeBoundingSphere()
    proxy.geometry=g
    proxy.material=mesh.material
    const world=proxy.matrixWorld
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,instance)
      world.multiplyMatrices(mesh.matrixWorld,instance)
      // The prototype's sphere already includes the full wind allowance.
      if(!raycaster.ray.intersectsSphere(bounds.copy(g.boundingSphere!).applyMatrix4(world)))continue
      const e=world.elements,x=e[12],z=e[14],time=clock.value
      const gust=Math.sin(.52*x+.37*z+time*1.55),ripple=Math.sin(2.9*x-1.6*z+time*3.7)
      const dx=.32*strength*(.14+.094*gust+.043*ripple),dz=.32*strength*.042*ripple
      const u=(dx*e[0]+dz*e[2])/Math.hypot(e[0],e[1],e[2])
      const v=(dx*e[8]+dz*e[10])/Math.hypot(e[8],e[9],e[10])
      shear.set(1,u,0,0, 0,1-.5*(u*u+v*v),0,0, 0,v,1,0, 0,0,0,1)
      world.multiply(shear)
      const start=hits.length
      proxy.raycast(raycaster,hits)
      if(hits.length===start)continue
      normal.getNormalMatrix(shear)
      for(let j=start;j<hits.length;j++){
        const hit=hits[j]
        hit.instanceId=i
        hit.object=mesh
        // Viewport.normalAt applies the unbent instance matrix afterwards.
        hit.face?.normal.applyNormalMatrix(normal)
        hit.normal?.applyNormalMatrix(normal)
      }
    }
  }
}

function material(clock:T.IUniform<number>,wind:number){
  const mat=new T.MeshStandardMaterial({name:'wildflower',side:T.DoubleSide,vertexColors:true,roughness:.91})
  mat.customProgramCacheKey=()=> 'zaojing-wildflower'
  mat.onBeforeCompile=s=>{
    windShader(s,clock,wind)
    // A little light crosses the thin blade or corolla. The incoming light
    // already carries shadow attenuation. No additive glow in full shade.
    s.fragmentShader=s.fragmentShader.replace('#include <lights_physical_pars_fragment>',`
      #include <lights_physical_pars_fragment>
      void shadeFlower(IncidentLight l,vec3 p,vec3 n,vec3 v,vec3 nc,PhysicalMaterial m,inout ReflectedLight r){
        RE_Direct_Physical(l,p,n,v,nc,m,r);
        float back=max(0.,-dot(l.direction,n));
        r.directDiffuse+=l.color*BRDF_Lambert(m.diffuseContribution)*back*.48;
      }
      #undef RE_Direct
      #define RE_Direct shadeFlower`)
  }
  return mat
}

const up=new T.Vector3(0,1,0),turn=Math.PI*2,spiral=Math.PI*(3-Math.sqrt(5))
const radial=(a:number)=>new T.Vector3(Math.cos(a),0,Math.sin(a))
const scaled=(p:T.Vector3,l:number)=>p.clone().multiplyScalar(l)
const shade=(c:T.Color,l:number)=>c.clone().multiplyScalar(l)
const pale=new T.Color('#fff3cb')

/** One opaque indexed mesh in metres, local origin at the common root.
 * Petal shape and phyllotaxis depend on form and variant, never pigment. */
export function wildflower(style:Wildflower,variant:number,height:number,clock:T.IUniform<number>,wind:number):Part[]{
  if(!Number.isFinite(height)||height<=0)throw Error('花草高度必须大于零。')
  const {form}=style,plume=form==='plume',spike=form==='spike',cup=form==='cup'
  const random=rng('wildflower/'+form+'/'+variant)
  const pigment=new T.Color(style.pigment)
  const stem=new T.Color(plume?'#978346':'#618237').lerp(new T.Color('#839039'),random()*.3)
  const pos:number[]=[],rgb:number[]=[],idx:number[]=[]
  function vertex(p:T.Vector3,color:T.Color){
    pos.push(p.x,p.y,p.z)
    rgb.push(Math.min(1,color.r),Math.min(1,color.g),Math.min(1,color.b))
    return pos.length/3-1
  }
  // Sweep a creased leaf from a midrib. At the tip, both sides meet again.
  function leaf(root:T.Vector3,angle:number,length:number,width:number,lift:number,droop:number,tint:T.Color){
    const dir=radial(angle),side=radial(angle-Math.PI/2)
    const at=(t:number)=>root.clone().addScaledVector(dir,length*t).addScaledVector(up,t*(lift-droop*t))
    const a=vertex(root,shade(tint,.58)),p=at(.41)
    const b=vertex(p.clone().addScaledVector(side,-width),shade(tint,.9))
    const c=vertex(p.clone().addScaledVector(up,.5*width),shade(tint,1.25))
    const d=vertex(p.clone().addScaledVector(side,width),tint)
    const q=at(.74)
    const f=vertex(q.clone().addScaledVector(side,-.47*width),tint)
    const g=vertex(q.clone().addScaledVector(side,.72*width),shade(tint,1.19))
    const e=vertex(at(1),shade(tint,1.4))
    idx.push(a,b,c,a,c,d,b,f,c,c,f,g,c,g,d,f,e,g)
  }
  // A closed spindle, also used for the contrasting domed flower centres.
  function spindle(base:T.Vector3,axis:T.Vector3,r:number,sides:number,dark:T.Color,light:T.Color){
    const u=new T.Vector3().crossVectors(axis,new T.Vector3(1,0,0)).normalize()
    const v=new T.Vector3().crossVectors(axis,u).normalize()
    const a=vertex(base,dark),tip=vertex(base.clone().add(axis),light)
    const middle=base.clone().addScaledVector(axis,.42)
    const start=pos.length/3
    for(let i=0;i<sides;i++){
      const t=i*turn/sides
      vertex(middle.clone().addScaledVector(u,r*Math.cos(t)).addScaledVector(v,r*Math.sin(t)),dark.clone().lerp(light,.48))
      const j=start+i,k=start+(i+1)%sides
      idx.push(a,k,j,tip,j,k)
    }
  }
  function bloom(p:T.Vector3,a:number,scale:number,tint:T.Color){
    const axis=up.clone().addScaledVector(radial(a),.18+random()*.57).normalize()
    const u=radial(a-Math.PI/2),v=new T.Vector3().crossVectors(axis,u)
    const n=cup?5:10,phase=random()*turn
    // Radial petals are folded along their length. Cup petals turn upwards
    // and overlap. Rays of a daisy open into a shallower, scalloped disc.
    for(let i=0;i<n;i++){
      const t=phase+turn*i/n
      const d=scaled(u,Math.cos(t)).addScaledVector(v,Math.sin(t))
      const side=new T.Vector3().crossVectors(axis,d)
      const l=scale*(cup?.125:.118)*(.90+.17*random())
      const w=cup?.76:.275,h=cup?.47+.36*random():.10+.25*random()
      const hue=shade(tint,.89+random()*.18)
      const lip=hue.clone().lerp(pale,.026+.065*random())
      const point=(x:number,y:number,z:number)=>p.clone().addScaledVector(d,l*x).addScaledVector(side,l*w*y).addScaledVector(axis,l*z)
      const root=vertex(point(.07,0,0),cup?new T.Color('#361328'):shade(hue,.54))
      const b=vertex(point(cup?.37:.55,-.71,h*.39),hue)
      const c=vertex(point(cup?.39:.58,0,h*.23),shade(hue,cup?.52:.77))
      const e=vertex(point(cup?.37:.55,.71,h*.39),hue)
      const f=vertex(point(cup?.68:.88,-.83,h*(cup?.82:1.05)),cup?hue:lip)
      const g=vertex(point(cup?.77:1,0,h*(cup?.58:.95)),shade(hue,1.16))
      const j=vertex(point(cup?.68:.88,.83,h*(cup?.72:.96)),cup?hue:lip)
      idx.push(root,b,c,root,c,e,b,f,c,c,f,g,c,g,j,c,j,e)
      if(cup){
        // A ruffled, split lip catches light even at grazing angles. The
        // centre notch and rolled sides keep neighbouring petals distinct.
        const a0=vertex(point(.79,-.88,h*(.84+.37*random())),lip)
        const a1=vertex(point(1.02,-.49,h*(.97+.24*random())),hue)
        const a2=vertex(point(.97,.03,h*.87),lip)
        const a3=vertex(point(1.01,.4,h*(.83+.27*random())),shade(hue,1.11))
        const a4=vertex(point(.82,.78,h*.78),lip)
        idx.push(f,a0,a1,f,a1,g,g,a1,a2,g,a2,a3,g,a3,j,j,a3,a4)
      }
    }
    spindle(p.clone().addScaledVector(axis,-.008),scaled(axis,(cup?.044:.036)*scale),scale*(cup?.032:.036),cup?8:9,
      new T.Color(cup?'#231124':'#aa4d0c'),new T.Color(cup?'#512137':'#ffe699'))
    if(cup)for(let i=0;i<4;i++){
      const t=phase+i*turn/4
      const d=scaled(u,Math.cos(t)).addScaledVector(v,Math.sin(t))
      const base=p.clone().addScaledVector(d,scale*.012)
      spindle(base,scaled(axis,.043*scale).addScaledVector(d,.014*scale),.006*scale,3,
        new T.Color('#412031'),new T.Color('#ffda59'))
    }
  }
  const phase=random()*turn
  for(let i=0;i<4;i++){
    const a=phase+i*spiral+(random()-.5)*.49
    const dir=radial(a),side=radial(a+Math.PI/2),swerve=(random()-.5)*.13
    const radius=i===0?.07:.175+.065*random()
    const rise=i===0?.94:.64+.24*random()
    const head=plume?.365:spike?.305:0
    const center=(t:number)=>scaled(dir,radius*(t*1.27-.27*t*t))
      .addScaledVector(up,t*rise).addScaledVector(side,swerve*Math.sin(Math.PI*t))
    const tint=shade(pigment,.87+random()*.19)
    // Tubular stems. Attach leaves to their actual section centres.
    let previous=0
    for(let j=0;j<5;j++){
      const t=j*.25,p=center(t),r=(.008-.0045*t)*(plume?.84:1)
      const section=pos.length/3
      for(let m=0;m<3;m++){
        vertex(p.clone().addScaledVector(radial(a+m*turn/3),r),shade(stem,.46+t*.59))
        if(j){
          const next=(m+1)%3
          idx.push(previous+m,section+m,previous+next,previous+next,section+m,section+next)
        }
      }
      previous=section
      if(j<4){
        const f=.93-.18*j+.19*random()
        leaf(p,a+spiral*j+(random()-.5)*.61,f*(plume?.28:.215),f*(plume?.023:.042),
          f*(plume?.58:.37),f*(plume?.40:.23),shade(stem,.68+.16*j))
      }
    }
    if(!head){
      bloom(center(1),a,.86+random()*.23,tint)
    }else{
      // Stagger ascending florets around a tapering, curved flowering axis.
      const count=plume?8:12
      for(let j=0;j<count;j++){
        const f=j/(count-1),t=1-head+head*f
        const seg=Math.min(3,Math.floor(t*4))
        const root=center(seg/4).lerp(center((seg+1)/4),t*4-seg),ang=a+j*spiral
        const length=(plume?.164:.088)*(.82+.30*random())*(1-.55*f)
        const sprig=scaled(radial(ang),length*(plume?.60:.91)*(1-.65*f)).addScaledVector(up,length)
        const tip=tint.clone().lerp(pale,(plume?.14:.06)+.11*f)
        if(plume){
          spindle(root,sprig,length*.10,3,shade(tint,.64),tip)
          // Three narrow, diverging awns grow from the grain. Their middles
          // arc away from the stalk and the tips curl back towards the sky.
          for(const k of [-1,0,1]){
            const angle=ang+k*.61,side=radial(angle-Math.PI/2)
            const len=length*(1.07+.5*random()),arm=scaled(radial(angle),len*.57*(1-.66*f))
            const start=root.clone().addScaledVector(sprig,.23)
            const mid=start.clone().addScaledVector(arm,.64).addScaledVector(up,len*.43)
            const a=vertex(start,shade(tint,.71))
            const b=vertex(mid.clone().addScaledVector(side,-.043*len),tip)
            const c=vertex(mid.clone().addScaledVector(side,.043*len),tip)
            const d=vertex(start.add(arm).addScaledVector(up,len),shade(tip,1.09))
            idx.push(a,b,c,b,d,c)
          }
        }else spindle(root,sprig,.031*(1-.35*f),4,shade(tint,.64),tip)
      }
    }
  }
  let highest=0,extent=0
  for(let i=0;i<pos.length;i+=3){
    highest=Math.max(highest,pos[i+1])
    extent=Math.max(extent,Math.hypot(pos[i],pos[i+2]))
  }
  const y=height/highest,xz=Math.min(y,.36*height/extent)
  for(let i=0;i<pos.length;i+=3){pos[i]*=xz;pos[i+1]*=y;pos[i+2]*=xz}
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geometry.setIndex(idx)
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  const strength=Math.min(1,Math.max(0,wind))
  geometry.boundingSphere!.radius+=.09*height*strength
  return [{geometry,material:material(clock,strength)}]
}
