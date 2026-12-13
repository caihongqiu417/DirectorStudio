import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {clone} from 'three/addons/utils/SkeletonUtils.js'

import {collar} from './tailor.mjs'
import {fitMouth,sculptHarbor} from './facial.mjs'
export {bindFantasy} from './fantasy.mjs'

const keep = new Set(['FaceBody', 'Eyes', 'Teeth', 'Tongue', 'Brows'])
const smooth = (a,b,x)=>T.MathUtils.smoothstep(x,a,b)
const looks={scholar:['azurite','harborWoman'],pilot:['cinnabar','harborMan']}

export function castLooks(cast,hero=true){
  const next={scholar:0,pilot:0}
  return cast.map(({appearance,look},i)=>{
    const kind=appearance==='pilot'||appearance==='scholar'?appearance:i%2?'pilot':'scholar'
    if(!hero)return kind
    const explicit=looks.scholar.includes(look)?'scholar':looks.pilot.includes(look)?'pilot':null
    if(explicit){
      next[explicit]=1-looks[explicit].indexOf(look)
      return look
    }
    return looks[kind][next[kind]++%2]
  })
}

function skin(mesh,scholar,harbor=false) {
  const geo = mesh.geometry
  const p=geo.attributes.position
  const vis=[]
  const rgb=[]
  // Head, neck and hands remain on the actor, including blink and speech morphs.
  for(let i=0;i<p.count;i++){
    const x=Math.abs(p.getX(i)),y=p.getY(i),z=p.getZ(i)
    vis.push(x>(scholar?.30:.39)||y>(scholar?1.221:1.336)&&x<.088)
    if(scholar&&!harbor&&x<.09&&y>1.22){
      const tuck=smooth(.048,.077,x)*(1-smooth(1.237,1.266,y))
      p.setX(i,p.getX(i)*(1-.17*tuck))
    }
    const h=y-(scholar?1.393:1.528)
    const front=smooth(.082,.115,z)
    const lip=front*Math.exp(-((x/.024)**4+((y-(scholar?1.331:1.455))/.008)**2))
    const blush=front*Math.exp(-(((x-.046)/.023)**2+((h+.022)/.014)**2))
    const shade=front*Math.exp(-(((x-.03)/.022)**2+((h-.004)/.009)**2))
    rgb.push(1-.27*shade-.1*lip,1-.18*blush-(scholar?.75:.30)*lip-.46*shade,1-.09*blush-(scholar?.58:.24)*lip-.31*shade)
  }
  if(!harbor){
    const idx=geo.index.array,tri=[]
    for(let i=0;i<idx.length;i+=3) if(vis[idx[i]]&&vis[idx[i+1]]&&vis[idx[i+2]])tri.push(idx[i],idx[i+1],idx[i+2])
    geo.setIndex(tri)
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  const m=mesh.material
  m.vertexColors=true
  m.roughness=.54
  if(!harbor)m.color.setRGB(1,.93,.93)
  else if(scholar)m.color.setRGB(.83,.62,.46)
  else m.color.setRGB(.91,.78,.69)
}

// Share textures and the untouched clothes. Fitting the other costume removes
// faces under the sleeves and offsets the teeth, so fork those buffers first.
export function harborVariant(source,scholar){
  const model=clone(source.scene)
  for(const name of keep){
    const part=model.getObjectByName(name)
    part.material=part.material.clone()
    if(name==='FaceBody'||name==='Teeth')part.geometry=part.geometry.clone()
  }
  const face=model.getObjectByName('FaceBody')
  sculptHarbor(face,scholar)
  skin(face,scholar,true)
  finishFace(model,scholar,true)
  if(!scholar){
    const hair=model.getObjectByName('TiedHair').material
    const brow=model.getObjectByName('Brows').material
    hair.color.setRGB(1,1,1)
    brow.onBeforeCompile=hair.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        float strand=sqrt(dot(diffuseColor.rgb,vec3(.299,.587,.114)));
        diffuseColor.rgb=vec3(.82,.87,.94)*min(.81,1.95*strand);
      `)
    }
  }
  return {scene:model}
}

export async function dressHero(source,scholar){
  const model=source.scene
  const name=scholar?'Azurite':'Cinnabar'
  if(model.getObjectByName(name))return source
  const {scene}=await new GLTFLoader().loadAsync('/app/hero/'+name+'.glb')
  const costume=scene.getObjectByName(name)
  const face=model.getObjectByName('FaceBody')
  if(!costume?.isSkinnedMesh||!face?.isSkinnedMesh||
     costume.skeleton.bones.some((b,i)=>b.name!==face.skeleton.bones[i]?.name))
    throw Error('角色骨架不匹配 '+name)
  const old=[]
  model.traverse(o=>{if(o.isMesh&&!keep.has(o.name))old.push(o)})
  for(const m of old)m.removeFromParent()
  skin(face,scholar)
  collar(face,scholar)
  finishFace(model,scholar)
  costume.bind(face.skeleton,face.bindMatrix)
  face.parent.add(costume)
  return source
}

function finishFace(model,scholar,harbor=false){
  fitMouth(model.getObjectByName('FaceBody'),scholar)
  const brow=model.getObjectByName('Brows').material
  brow.roughness=.86
  brow.alphaTest=scholar?.055:.33
  const teeth=model.getObjectByName('Teeth')
  // Keep the incisors in the shadow of the lips. Use the same offset for all
  // expressions, since GLTFLoader stores facial morphs as relative deltas.
  const p=teeth.geometry.attributes.position
  for(let i=0;i<p.count;i++)p.setZ(i,p.getZ(i)-.0045)
  teeth.material.color.setRGB(.095,.075,.065)
  teeth.material.roughness=.83
  model.getObjectByName('Tongue').material.color.setRGB(.21,.12,.12)
  const eyes=model.getObjectByName('Eyes').material
  eyes.roughness=.19
  eyes.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 cornea;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ncornea=position;')
    shader.fragmentShader='varying vec3 cornea;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 pupil=vec2(cornea.x-sign(cornea.x)*${scholar?'.0273':'.029'},cornea.y-${scholar?'1.3927':'1.528'});
      float d=length(pupil);
      float spoke=sin(75.*atan(pupil.y,pupil.x)+d*2500.);
      vec3 shade=${harbor?(scholar?'vec3(.32,.177,.047)':'vec3(.134,.17,.18)'):(scholar?'vec3(.046,.181,.166)':'vec3(.29,.108,.032)')};
      vec3 iris=shade*(1.-smoothstep(-.004,.004,pupil.y))*(.64+.2*spoke);
      iris*=smoothstep(.0021,.0031,d)*(1.-smoothstep(.0043,.0057,d));
      diffuseColor.rgb=mix(iris+.008,diffuseColor.rgb,smoothstep(.0057,.0063,d));
      totalEmissiveRadiance+=vec3(1.14,1.12,1.)*(1.-smoothstep(.00045,.00108,length(pupil-vec2(-.0019,.0016))));
    `)
  }
  eyes.customProgramCacheKey=()=>`iris-${scholar}-${harbor}`
}
