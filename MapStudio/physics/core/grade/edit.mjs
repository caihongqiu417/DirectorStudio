// Re-evaluate a captured walk on a static terrain corridor. Preserve edits
// to the water, cloth and props, but never project a projected leg twice.
import {createSystem} from '../../actors/index.mjs'
import {reblock} from '../placement/index.mjs'
import {fitWalking} from './index.mjs'
import {corridorSample} from './corridor.mjs'
import {rotatedLegs} from './legs.mjs'

export function adjustWalk(source,{id,value,yaw=0}){
  if(value[1]!==0)throw Error('贴坡时脚下高度由地形决定，请只调整 X、Z 和朝向')
  const project=structuredClone(source)
  const {grade,levelWalk}=project.metadata
  if(!levelWalk||grade.id!==id||levelWalk.metadata.sceneBase!==project.metadata.sceneBase)
    throw Error('缺少同一版本的原始走位，不能覆盖已贴坡的关节')
  const flat=reblock(levelWalk,{id,offset:value,yaw}).project
  const actor=flat.systems.actors
  const solver=createSystem(actor)
  const raw=flat.frames.map((f,tick)=>{
    const frame=solver.step({...f,tick,dt:1/flat.fps})
    const contacts=frame.channels.actors[0].contacts
    return {joints:frame.actors[0].joints,contacts}
  })
  const {tracks,floor}=actor,rig=tracks[id].rig
  if(tracks[id].contacts.some(c=>c.kind!=='foot'))throw Error('新的走位触及额外支撑面，请先检查座具与扶手')
  const mesh=project.systems.scene.scene.meshes[grade.geometry.excerpt]
  const {positions,indices}=mesh.primitives[0]
  const triangles=mesh.sourceFaces.map(([pi,face],i)=>({pi,face,points:[0,1,2].map(k=>{
    const n=indices[i*3+k]*3
    return positions.slice(n,n+3)
  })}))
  const sample=corridorSample({triangles,revision:project.metadata.sceneBase,id:grade.bedId,geometry:mesh.source})
  const result=fitWalking(raw,{sample,floor,rig,fps:flat.fps})
  const [x0,z0,x1,z1]=grade.fit.bounds
  for(const [t,f] of project.frames.entries()){
    const a=f.actors[0]
    const j=result[t].joints
    for(const side of ['Left','Right'])for(const [joint,radius] of [['Foot',rig.heel],['Toes',rig.toe]]){
      const [x,,z]=j[side+joint]
      if(Math.min(x-x0,x1-x,z-z0,z1-z)<radius)throw Error('脚步超出已采样的地形范围，请缩小走位')
    }
    const original=flat.frames[t].actors[0]
    if(original.rotations)a.rotations=rotatedLegs(original,j)
    a.joints=j
  }
  grade.supports=tracks[id].contacts.map(({side,start,end})=>({side,start,end}))
  project.metadata.levelWalk=flat
  return project
}
