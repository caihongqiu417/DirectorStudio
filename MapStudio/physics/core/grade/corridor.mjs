import {createIndexedFloor} from './cells.mjs'

// The portable example stores only the camera corridor in world metres.
// The subset has its own geometry identity and retains the source face IDs.
export function corridorSample({triangles,revision,id,geometry}){
  if(!Array.isArray(triangles)||!triangles.length||![revision,id,geometry].every(x=>typeof x==='string'&&x))
    throw Error('缺少地形来源或地形三角面')
  const key='excerpt/'+geometry
  const positions=[],indices=[],min=[Infinity,Infinity,Infinity],max=min.map(()=>-Infinity)
  for(const tri of triangles){
    if(!Array.isArray(tri.points)||tri.points.length!==3||!Number.isSafeInteger(tri.face)||!Number.isSafeInteger(tri.pi))
      throw Error('需要原始三角面编号和三个顶点')
    for(const p of tri.points){
      if(!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite))throw Error('无效的地形顶点')
      for(let i=0;i<3;i++){
        min[i]=Math.min(min[i],p[i])
        max[i]=Math.max(max[i],p[i])
      }
      indices.push(indices.length)
      positions.push(...p)
    }
  }
  const mesh={hash:key,min,max,primitives:[{positions,indices}]}
  const bodies=[{id,geometry:key,collision:'floor',position:[0,0,0],scale:[1,1,1],rotation:[0,0,0,1],
    surfaces:[{role:'floor',id:key,primitive:0,material:null}]}]
  const scene={revision,coordinates:'RH_Y_UP_METRES_XYZW',bodies,meshes:{[key]:mesh}}
  const floor=createIndexedFloor(scene,{frame:{bodies,channels:{scene:{revision}}}})
  return p=>{
    const hit=floor(p)
    if(!hit.valid)return hit
    const {pi,face}=triangles[hit.face]
    return {...hit,sourceFace:{geometry,primitive:pi,face}}
  }
}
