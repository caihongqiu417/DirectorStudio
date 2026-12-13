import * as T from 'three'
import { rng,localXZ } from '../sdk/geometry.js'
import type { XZ } from '../sdk/model.js'
import type { Compiled } from '../sdk/compiler.js'
import type { ModelUse } from './library.js'

/** Dried leaves belong to ground cover. Sample the visible triangles so
 * a path on a bank can collect leaves at its own height. Locations depend
 * on the world seed and source ID, never the camera or a frame number. */
export function litter(site:Compiled,models:ModelUse[],support:T.Mesh[]){
  const {ground,world}=site
  if(!world.terrain.cover||world.sky.season!=='autumn')return
  const trees=models.flatMap(m=>{
    const leaves=m.model.parts.find(part=>part.material.userData.deciduous)
    return leaves?[{m,leaves}]:[]
  })
  if(!trees.length)return
  const ray=new T.Raycaster()
  ray.firstHitOnly=true
  ray.ray.direction.set(0,-1,0)
  const positions:number[]=[],colors:number[]=[],indices:number[]=[]
  const radius=world.terrain.span/2
  const footprints=site.objects.filter(n=>n.body.kind==='building')
  const maxPerTree=Math.min(230,Math.floor(16000/trees.length))
  const axis=new T.Vector3(),side=new T.Vector3(),up=new T.Vector3()
  const color=new T.Color()
  for(const {m,leaves} of trees){
    const random=rng(world.seed+'@'+m.node.id)
    const bounds=leaves.geometry.boundingBox!.clone().applyMatrix4(m.matrix)
    const size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3())
    const reach=Math.max(size.x,size.z)*.55
    const groups=Math.min(maxPerTree/7,Math.ceil(reach*reach*world.terrain.cover*4))
    for(let i=0;i<groups;i++){
      const a=random()*Math.PI*2,dist=reach*(.41+random()*1.22)
      const cx=center.x+Math.sin(a)*dist+size.y*world.sky.wind*random()
      const cz=center.z+Math.cos(a)*dist
      for(let j=0;j<7;j++){
        const x=cx+(random()-.5)*1.38,z=cz+(random()-.5)*1.38,p:XZ=[x,z]
        if(Math.max(Math.abs(x),Math.abs(z))>radius)continue
        if(footprints.some(n=>{
          if(n.body.kind!=='building')return false
          const [u,v]=localXZ(n,p)
          return Math.abs(u)<n.body.width/2+n.body.porch+.4&&Math.abs(v)<n.body.depth/2+n.body.porch+1.1
        }))continue
        const surface=ground.sample(p)
        if(surface.clear||surface.protected)continue
        ray.ray.origin.set(x,bounds.max.y,z)
        const hit=ray.intersectObjects(support,false)[0]
        if(!hit?.face||hit.point.y<=(ground.waterAt(p)??-Infinity))continue
        up.copy(hit.face.normal).transformDirection(hit.object.matrixWorld)
        if(up.y<.73)continue
        const angle=random()*Math.PI*2,length=.032+.052*random()
        axis.set(Math.cos(angle),0,Math.sin(angle)).projectOnPlane(up).normalize()
        side.crossVectors(up,axis)
        color.copy(leaves.material.color).multiply(m.color).lerp(new T.Color(0xc46418),random()*.46).multiplyScalar(.52+.41*random())
        const start=positions.length/3,pt=hit.point.clone()
        for(const [u,v,h] of [[-1,0,.07],[-.34,.52,.11],[.23,.43,.18],[1,0,.04],[.16,-.41,.13],[-.34,-.5,.19],[0,0,0]]){
          pt.copy(hit.point).addScaledVector(axis,u*length).addScaledVector(side,v*length).addScaledVector(up,.006+length*h)
          positions.push(pt.x,pt.y,pt.z);colors.push(color.r,color.g,color.b)
        }
        for(let k=0;k<6;k++)indices.push(start+6,start+(k+1)%6,start+k)
      }
    }
  }
  if(!indices.length)return
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setIndex(indices);g.computeVertexNormals()
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({name:'落叶',side:T.DoubleSide,vertexColors:true,roughness:.93}))
  mesh.name='落叶';mesh.userData.detail=mesh.userData.local=mesh.receiveShadow=true
  return mesh
}
