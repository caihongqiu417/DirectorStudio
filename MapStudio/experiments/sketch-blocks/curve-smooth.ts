import {Mesh,Quaternion,Vector3,type Group} from 'three'

/** Call once after updating the newly built viewport's matrixWorld.
 * Weld lighting across matching top vertices, never across a soffit, a
 * vertical fascia, another assembly or a deliberate sharp fold. Meshes and
 * picking stay separate. This also works for reloaded ordinary prisms. */
export function smoothCurve(objects:Group){
  type Vertex={mesh:Mesh,up:Vector3,inv:Quaternion,i:number}
  const buckets=new Map<string,Vertex[]>()
  objects.traverse(mesh=>{
    if(!(mesh instanceof Mesh))return
    const id=String(mesh.userData.id).match(/^(.*_roof_(face|lining)(?:dome|vault|swept))/)
    if(!id)return
    const side=id[2]==='lining'?-1:1
    const {position,normal}=mesh.geometry.attributes
    const rotation=mesh.getWorldQuaternion(new Quaternion())
    const up=new Vector3(0,side,0).applyQuaternion(rotation),inv=rotation.invert()
    const tmp=new Vector3()
    for(let i=0;i<position.count;i++){
      if(normal.getY(i)*side<.99999)continue
      const xyz=tmp.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld)
      const key=id[1]+'/'+xyz.toArray().map(v=>Math.round(v*10000)).join('/')
      if(!buckets.has(key))buckets.set(key,[])
      buckets.get(key)!.push({mesh,up,inv,i})
    }
  })
  const v=new Vector3()
  for(const list of buckets.values()){
    const faces=[...new Set(list.map(p=>p.up))]
    if(faces.length<2)continue
    for(const {mesh,up,inv,i} of list){
      v.set(0,0,0)
      for(const n of faces)if(up.dot(n)>.755)v.add(n)
      v.normalize().applyQuaternion(inv)
      const normal=mesh.geometry.attributes.normal
      normal.setXYZ(i,v.x,v.y,v.z)
      normal.needsUpdate=true
    }
  }
}
