import {Box3,Vector3} from 'three'
import type {Ground} from '../sdk/land.js'
import type {View} from '../sdk/model.js'
import type {SceneView} from './set.js'
import {dist} from '../sdk/geometry.js'

// When a road is only resurfaced, widened or graded, its whole bounding
// box can span the world. Find a useful place to compare from the same
// camera. For reroutes we need to see the extent of both alignments.
export function roadShot(a:Ground,b:Ground,id:string,aspect:number):View|undefined{
  const old=a.roads.get(id),next=b.roads.get(id)
  if(!old?.node.visible||!next?.node.visible||old.route.use!=='road'||next.route.use!=='road')return
  const {curve}=next
  if(old.curve.points.length!==curve.points.length||
    curve.points.some((p,i)=>dist(p,old.curve.points[i])>.001))return
  const width=Math.max(old.width,next.width)
  const formed=old.route.gradeLimit!==undefined||next.route.gradeLimit!==undefined
  const count=formed?Math.min(1024,Math.ceil(curve.length/.5)):1
  let score=.005,station=.5
  if(formed)for(let i=0;i<=count;i++)for(const d of [-width/2,0,width/2]){
    const pt=curve.at(i/count,d).point
    const delta=Math.abs(a.height(pt)-b.height(pt))
    if(delta>score){score=delta;station=i/count}
  }
  // Keep the eye over the road looking along its tangent. Keep the camera
  // above both versions even if the cut is deeper than the path is wide.
  const {point:[x,z],right:[u,v]}=curve.at(station)
  const h=Math.max(width*1.65,4,score*1.5)/Math.min(aspect,1)
  const y=Math.max(a.height([x,z]),b.height([x,z]))
  const run=(station>.5?1:-1)*h*.86
  const ex=x+v*run,ez=z-u*run
  const ey=Math.max(y+h,a.height([ex,ez])+h*.55,b.height([ex,ez])+h*.55)
  return {eye:[ex,ey,ez],target:[x,y-score*.4,z],aspect,fov:50}
}

type Frame=Pick<SceneView,'site'|'boxes'>
export function reviewShot(a:Frame,b:Frame,ids:string[],aspect:number):View|undefined{
  if(ids.length===1){
    const local=roadShot(a.site.ground,b.site.ground,ids[0],aspect)
    if(local)return local
  }
  const box=new Box3()
  for(const view of [a,b])for(const id of ids){
    const part=view.boxes.get(id)
    if(part)box.union(part)
  }
  if(box.isEmpty())return
  const centre=box.getCenter(new Vector3())
  const radius=Math.max(.9,box.getSize(new Vector3()).length()/2)
  const eye=centre.clone().addScaledVector(new Vector3(.43,.85,.77).normalize(),radius*2.85/Math.min(1,aspect))
  return {eye:eye.toArray(),target:centre.toArray(),aspect,fov:50}
}
