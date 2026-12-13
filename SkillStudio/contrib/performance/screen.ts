import {Camera,Mesh,Vector3,Vector2,Raycaster,MathUtils,type Object3D} from 'three'
import type {Skill} from '../../sdk/model.js'

/** 只改变画面持物的比例，渐入和渐出均位于旋转段内。time 是本次施放的相对秒数。 */
export function spinScale(skill:Pick<Skill,'spin'|'release'|'duration'|'propScale'>,time:number){
  const age=time-skill.release, fade=Math.min(.08,skill.duration*.5)
  if(!skill.spin||!fade||age<=0||age>=skill.duration)return 1
  const weight=MathUtils.smoothstep(Math.min(age,skill.duration-age),0,fade)
  return MathUtils.lerp(1,skill.propScale??1,weight)
}

/** 仅用于当前帧。道具根原点在掌内，Y 轴沿装饰伸展。量最终可见三角面，忽略光晕。 */
export function heldExtent(root:Object3D){
  if(!root.visible)return
  root.updateWorldMatrix(true,true)
  const grip=root.getWorldPosition(new Vector3())
  const dir=new Vector3(0,1,0).transformDirection(root.matrixWorld)
  const point=new Vector3(),tip=new Vector3()
  let length=0
  root.traverseVisible(o=>{
    if(!(o instanceof Mesh)||o.material?.isShaderMaterial)return
    const pos=o.geometry.getAttribute('position')
    for(let i=0;i<pos.count;i++){
      point.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld)
      const h=point.sub(grip).dot(dir)
      if(h>length){length=h;tip.copy(point).add(grip)}
    }
  })
  return length>0?{grip,tip,length}:undefined
}

/** 传入已渲染的该次施放和作品时间（秒）。输出相对视口的 CSS 像素，供 FrameInk.blades。 */
export function projectHeld(root:Object3D,skill:Skill,actorId:number,castStart:number,time:number,
  camera:Camera,width:number,height:number,occluders:Object3D[]=[]){
  const t=time-castStart
  if(!Number.isFinite(t)||!skill.spin||skill.prop!=='blade'||skill.pattern!=='field'||
    t<skill.release-1e-9||t>=skill.release+skill.duration-1e-9)return
  const axis=heldExtent(root)
  if(!axis||width<=0||height<=0)return
  camera.updateWorldMatrix(true,false)
  const a=axis.grip.clone().project(camera),b=axis.tip.clone().project(camera)
  const p=axis.tip.clone().lerp(axis.grip,.5)
  const m=p.clone().project(camera)
  if(![a,b,m].every(pt=>[pt.x,pt.y,pt.z].every(n=>Math.abs(n)<=1)))return
  const ray=new Raycaster()
  ray.setFromCamera(new Vector2(m.x,m.y),camera)
  ray.far=ray.ray.origin.distanceTo(p)-.005
  if(ray.intersectObjects(occluders,true).some(hit=>{
    for(let o:Object3D|null=hit.object;o;o=o.parent)if(!o.visible)return false
    return true
  }))return
  const pixel=(q:Vector3)=>({x:(1+q.x)*width*.5,y:(1-q.y)*height*.5})
  const grip=pixel(a),tip=pixel(b)
  if(Math.hypot(tip.x-grip.x,tip.y-grip.y)<8)return
  return {nodeId:skill.id,actorId,phase:'spin' as const,castStart,grip,tip,scale:skill.propScale??1}
}
