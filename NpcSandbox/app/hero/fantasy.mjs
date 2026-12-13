import * as T from 'three'
import {brocadeDye,collarDye,seal} from './regalia.mjs'
import {inlay} from './inlay.mjs'
import {mantle} from './mantle.mjs'

const visible=new Set(['FaceBody','Eyes','Teeth','Tongue','Brows','TiedHair','LStud','LLink','LDrop','RStud','RLink','RDrop'])

// Keep the second pair's own face, eyes and hair. Their performance meshes
// have the same vertex order and joint palette as the original lead pair.
// Share the bind data and morph deltas, replacing only the cut triangle list.
function cut(geometry,index) {
  const g=new T.BufferGeometry()
  g.attributes={...geometry.attributes}
  g.morphAttributes=geometry.morphAttributes
  g.morphTargetsRelative=geometry.morphTargetsRelative
  return g.setIndex(index)
}

function withoutHead(geometry,woman){
  const p=geometry.attributes.position,tri=geometry.index.array
  const skip=[]
  for(let i=0;i<p.count;i++){
    const y=p.getY(i),z=p.getZ(i)
    skip[i]=woman?y>1.253||y>1.005&&z<-.099:y>1.407
  }
  const index=[]
  for(let i=0;i<tri.length;i+=3)if(!skip[tri[i]]&&!skip[tri[i+1]]&&!skip[tri[i+2]])index.push(tri[i],tri[i+1],tri[i+2])
  return cut(geometry,index)
}

function fit(look,sources){
  const woman=look==='azurite'||look==='harborWoman'
  const key=woman?'azurite':'cinnabar'
  const donor=sources[key].scene
  const source=sources[look].scene
  const tunic=donor.getObjectByName(woman?'Azurite':'Cinnabar')
  const collar=donor.getObjectByName('ThreadedCollar')
  const face=source.getObjectByName('FaceBody')
  const other=look!==key
  return {
    relief:inlay(look,face.skeleton.bones),
    armour:other?withoutHead(tunic.geometry,woman):tunic.geometry,
    skin:other?cut(face.geometry,donor.getObjectByName('FaceBody').geometry.index):face.geometry,
    mark:seal(face.material,look),cloth:brocadeDye(tunic.material,look),
    collar:collar.geometry,roll:collarDye(collar.material,look),name:tunic.name
  }
}

function outfit(person,fitted){
  const {body}=person
  const face=body.getObjectByName('FaceBody')
  const original={geometry:face.geometry,material:face.material}
  const old=[]
  body.traverse(o=>{if(o.isMesh&&!visible.has(o.name))old.push([o,o.visible])})
  const garment=new T.Group()
  garment.name='FantasyCostume'
  const attach=(name,geometry,material)=>{
    const part=new T.SkinnedMesh(geometry,material)
    part.name=name
    part.castShadow=true
    part.frustumCulled=false
    part.bind(face.skeleton,face.bindMatrix)
    garment.add(part)
    return part
  }
  attach(fitted.name,fitted.armour,fitted.cloth)
  attach('FantasyCollar',fitted.collar,fitted.roll)
  attach('FantasyInlay',fitted.relief.geometry,fitted.relief.material)
  face.parent.add(garment)
  const drape=mantle(person.look,garment,face)
  garment.visible=false
  return (active,seconds,pos)=>{
    if(active!==garment.visible){
      garment.visible=active
      for(const [o,was] of old)o.visible=was&&!active
      face.geometry=active?fitted.skin:original.geometry
      face.material=active?fitted.mark:original.material
    }
    if(active){
      garment.updateMatrixWorld(true)
      drape(seconds,pos)
    }
  }
}

export function bindFantasy(sources){
  const patterns=new Map(),actors=new WeakMap()
  return (person,take,frame,i,pos)=>{
    const active=take.genre==='fantasy'
    if(!actors.has(person)){
      if(!active)return
      const key=person.look
      if(!patterns.has(key))patterns.set(key,fit(key,sources))
      actors.set(person,outfit(person,patterns.get(key)))
    }
    actors.get(person)(active,frame/take.fps,pos)
  }
}
