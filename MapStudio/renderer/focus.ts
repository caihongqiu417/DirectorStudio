import {Box3,Mesh,Raycaster,Vector3,type Object3D} from 'three'
import type {View} from '../sdk/model.js'
import type {SceneView} from './set.js'

// Preserve the requested distance and upright horizon. Try the preferred
// angle first, then orbit at the same distance before looking more steeply
// down. The same shot must work on both sides of a comparison.
export function clearShot(view:View,blocked:(eye:Vector3)=>number):View{
  const target=new Vector3(...view.target)
  const initial=new Vector3(...view.eye),offset=initial.clone().sub(target)
  const distance=offset.length()
  if(!distance)return view
  let best=blocked(initial),eye=initial
  if(best===0)return view
  const heading=Math.atan2(offset.x,offset.z)
  const pitch=Math.asin(offset.y/distance)
  for(const angle of [pitch,Math.min(1.24,pitch+.46),1.34]){
    const r=distance*Math.cos(angle)
    for(let i=Number(angle===pitch);i<12;i++){
      const yaw=heading+Math.ceil(i/2)*(i%2?-1:1)*Math.PI/6
      const point=new Vector3(r*Math.sin(yaw),distance*Math.sin(angle),r*Math.cos(yaw)).add(target)
      const misses=blocked(point)
      if(misses<best){best=misses;eye=point}
      if(best===0)return {...view,eye:eye.toArray()}
    }
  }
  return {...view,eye:eye.toArray()}
}

/** Avoid per-instance tests against entire forests. Intersect nearby solid
 * meshes in their real world transforms, including the building shell.
 * Transparent foliage and distant scenery are not reliable obstructions. */
export function focusShot(view:View,ids:string[],scenes:SceneView[]):View{
  const selected=new Set(ids),center=new Vector3(...view.target)
  const reach=center.distanceTo(new Vector3(...view.eye))
  if(!ids.length||ids.length>16||reach>65)return view
  const ray=new Raycaster()
  ray.firstHitOnly=true
  const checks=scenes.flatMap(scene=>{
    const boxes=ids.map(id=>scene.boxes.get(id)).filter((b):b is Box3=>!!b&&!b.isEmpty())
    if(!boxes.length)return []
    const samples=boxes.flatMap(box=>{
      const c=box.getCenter(new Vector3()),size=box.getSize(new Vector3())
      return [c,c.clone().addScaledVector(new Vector3(0,1,0),size.y*.36),
        c.clone().addScaledVector(new Vector3(0,1,0),-size.y*.26),
        ...[0,2].flatMap(k=>[-.32,.32].map(f=>c.clone().setComponent(k,c.getComponent(k)+size.getComponent(k)*f)))]
    })
    const blockers:Object3D[]=[scene.land.mesh]
    const nearby=(id:string)=>!selected.has(id)&&scene.boxes.get(id)!.distanceToPoint(center)<reach
    for(const {node,root} of scene.parts)
      if(root.visible&&node.body.kind!=='light'&&nearby(node.id))blockers.push(root)
    for(const {node,model,matrix} of scene.models){
      if(selected.has(node.sourceId)||node.sample!==undefined||!nearby(node.id))continue
      for(const {geometry,material} of model.parts){
        const m=new Mesh(geometry,material)
        m.matrixWorld.copy(matrix)
        blockers.push(m)
      }
    }
    return [{samples,blockers}]
  })
  if(!checks.length)return view
  const delta=new Vector3()
  return clearShot(view,eye=>{
    let misses=0
    for(const {samples,blockers} of checks){
      for(const p of samples){
        delta.subVectors(p,eye)
        ray.far=delta.length()-.002
        ray.set(eye,delta.normalize())
        if(ray.intersectObjects(blockers,true).length)misses++
      }
    }
    return misses
  })
}
