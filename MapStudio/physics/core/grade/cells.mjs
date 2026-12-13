import {Vector3} from 'three'
import {matrix} from '../../scene/space.mjs'
import {sampleScene,surfaceQuery} from '../../scene/index.mjs'
import {createFloorSampler} from '../placement/mixed/terrain/index.mjs'

// Broad phase for vertical probes only. The narrow phase stays identical
// to the scene SDK and retains material, face, vertex order and barycentrics.
function cells(mesh,body,size){
  const bins=new Map(),transform=matrix(body),v=new Vector3()
  let entries=0
  for(const [pi,part] of mesh.primitives.entries()){
    const {positions,indices}=part
    const xs=[],zs=[]
    for(let i=0;i<positions.length;i+=3){
      v.fromArray(positions,i).applyMatrix4(transform)
      xs.push(v.x)
      zs.push(v.z)
    }
    for(let i=0;i<indices.length;i+=3){
      const a=indices[i],b=indices[i+1],c=indices[i+2]
      const x0=Math.floor((Math.min(xs[a],xs[b],xs[c])-1e-8)/size)
      const x1=Math.floor((Math.max(xs[a],xs[b],xs[c])+1e-8)/size)
      const z0=Math.floor((Math.min(zs[a],zs[b],zs[c])-1e-8)/size)
      const z1=Math.floor((Math.max(zs[a],zs[b],zs[c])+1e-8)/size)
      entries+=(x1-x0+1)*(z1-z0+1)
      // A very large mesh can still be queried with the standard implementation.
      if(![x0,x1,z0,z1].every(Number.isSafeInteger)||entries>1_000_000)return null
      for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
        const key=x+','+z
        if(!bins.has(key))bins.set(key,mesh.primitives.map(p=>({positions:p.positions,indices:[],faces:[]})))
        const p=bins.get(key)[pi]
        p.indices.push(a,b,c)
        p.faces.push(i/3)
      }
    }
  }
  return bins
}

export function createIndexedFloor(scene,{cellSize=.5,frame=sampleScene(scene),...options}={}){
  if(!(Number.isFinite(cellSize)&&cellSize>0))throw Error('请给出正的网格宽度，单位为米')
  const cache=new Map()
  function query(source,body,ray){
    const mesh=source.meshes[body.geometry]
    if(!cache.has(body))cache.set(body,cells(mesh,body,cellSize))
    const index=cache.get(body)
    if(!index)return surfaceQuery(source,body,ray)
    const [x,,z]=ray.point
    const parts=index.get(Math.floor(x/cellSize)+','+Math.floor(z/cellSize))
    if(!parts)return null
    const view={meshes:{[body.geometry]:{...mesh,primitives:parts}}}
    const hit=surfaceQuery(view,body,ray)
    if(hit)hit.face=parts[hit.primitive].faces[hit.face]
    return hit
  }
  return createFloorSampler(scene,{...options,frame:structuredClone(frame),query})
}
