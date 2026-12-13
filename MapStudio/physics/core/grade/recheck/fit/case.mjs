import {corridorSample} from '../../corridor.mjs'

export function projectFloor(take){
  const {grade,sceneBase}=take.metadata
  const mesh=take.systems.scene.scene.meshes[grade.geometry.excerpt]
  if(mesh.source!==grade.geometry.original)throw Error('地面来源不一致')
  const {positions,indices}=mesh.primitives[0]
  const triangles=mesh.sourceFaces.map(([pi,face],i)=>({pi,face,points:[0,1,2].map(k=>{
    const j=3*indices[3*i+k]
    return positions.slice(j,j+3)
  })}))
  return corridorSample({triangles,id:grade.bedId,revision:sceneBase,geometry:mesh.source})
}
