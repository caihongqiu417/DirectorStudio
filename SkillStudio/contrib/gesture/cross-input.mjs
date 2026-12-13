import {PerspectiveCamera,Vector2,Vector3,Raycaster,Plane,Matrix4} from 'three'
import {modify} from '../../sdk/document.ts'

// Project the replay's CSS-local coordinates through the saved camera, not the current window.
export function frameAdapters(packet){
 const {camera,selection,work,strokes,frame,fps,revision,text}=packet
 const {nodeId,actorId,localToWorld,bladeEndpoints}=selection
 const node=work.project.skills.find(s=>s.id===nodeId)
 const layer=work.contours.layers.find(l=>l.id===nodeId)
 const actor=work.project.actors.find(a=>a.id===actorId)
 if(!node||!layer||layer.kind!=='prop'||!actor)throw Error('笔迹绑定的道具或演员已不存在')
 const [w,h]=camera.cssExtent
 const view=new PerspectiveCamera(camera.verticalFovDeg,w/h,camera.near,camera.far)
 view.position.fromArray(camera.eye);view.up.fromArray(camera.up);view.lookAt(...camera.focus);view.updateMatrixWorld()
 const pose=new Matrix4().fromArray(localToWorld),inverse=pose.clone().invert()
 const plane=new Plane(new Vector3(0,1,0),0).applyMatrix4(pose)
 const ray=new Raycaster()
 function local([x,y]){
  ray.setFromCamera(new Vector2(2*x/w-1,1-2*y/h),view)
  const hit=ray.ray.intersectPlane(plane,new Vector3())
  if(!hit)throw Error('笔迹没有落在选中道具的平面')
  const v=hit.applyMatrix4(inverse);return [v.x,v.z]
 }
 function pixel([x,z]){
  const v=new Vector3(x,0,z).applyMatrix4(pose).project(view)
  return {x:(v.x+1)*w/2,y:(1-v.y)*h/2}
 }
 const toXY=points=>points.map(([x,y])=>({x,y}))
 const brush={selectedId:nodeId,frame,fps,text,edit:{type:'reshape',id:nodeId,points:strokes.outlineCss.map(local)}}
 // Old gesture works stored angular speed in the contour. Bridge units explicitly.
 // Existing SDK values take precedence when replaying a newer work.
 const project=modify(work.project,nodeId,{spin:node.spin??layer.spin/(2*Math.PI),propScale:node.propScale??1})
 const drawing={revision,frame,activeId:nodeId,selectedIds:[nodeId],center:{x:actor.pos.x,y:actor.pos.z},
  blades:[{nodeId,actorId,castStart:selection.castStart,phase:selection.phase,grip:pixel(bladeEndpoints.grip),tip:pixel(bladeEndpoints.tip),scale:node.propScale??1}],
  strokes:[{pixels:toXY(strokes.lassoCss)},{pixels:toXY(strokes.outlineCss)}]}
 return {brush,intent:{project,activeId:nodeId,selectedIds:[nodeId],time:frame/fps,text,revision,drawing},pixel}
}
