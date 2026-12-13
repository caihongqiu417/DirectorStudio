import {Box3,Vector3,PerspectiveCamera} from 'three'
import type {SceneView} from './set.js'
import type {Node,View} from '../sdk/model.js'
import {clamp,deg} from '../sdk/geometry.js'
import {focusShot} from './focus.js'

/** Coordinates relative to the canvas in CSS pixels. The review controls
 * occupy a variable area, particularly when a list of options wraps. */
export type ClearFrame={width:number,height:number,top:number,bottom:number}
type Scene=Pick<SceneView,'boxes'|'site'>
const diagonal=(b:Box3)=>b.getSize(new Vector3()).length()

export function previewBounds(scenes:Scene[],ids:string[]){
  const bounds=new Box3()
  for(const scene of scenes)for(const id of ids){
    const box=scene.boxes.get(id)
    if(box&&!box.isEmpty())bounds.union(box)
  }
  return bounds
}

// A renamed, locked or regrouped node does not warrant a camera move.
// Compare authored local poses as well as the resulting visible boxes.
function appearance(n:Node|undefined){
  return n&&JSON.stringify([n.body,n.visible,n.position,n.rotation,n.scale,n.snap,n.rest,n.anchor,n.tint])
}

export function localSubjects(a:Scene,b:Scene,ids:string[]){
  const result:string[]=[]
  for(const id of ids){
    const before=a.site.byId.get(id),after=b.site.byId.get(id)
    if(!before&&!after){
      // A promoted sample leaves a hole in its source scatter. Its source
      // box may shrink, but only the new independent prop needs framing.
      const old=a.site.world.nodes.find(n=>n.id===id)?.body
      const next=b.site.world.nodes.find(n=>n.id===id)?.body
      if(old?.kind==='scatter'&&next?.kind==='scatter'&&
        JSON.stringify({...old,excluded:[]})===JSON.stringify({...next,excluded:[]}))continue
    }
    if(appearance(before)===appearance(after)&&(!a.boxes.has(id)||a.boxes.get(id)!.equals(b.boxes.get(id)??new Box3())))continue
    const kind=(after??before)?.body.kind
    // Never reframe terrain, light or a route as if it were a small prop.
    if(!kind||!['prop','shape','building'].includes(kind))return []
    if(a.boxes.has(id)||b.boxes.has(id))result.push(id)
  }
  return result
}

/** A very near box can cross the camera plane. Treat that as already close,
 * unless the whole subject lies behind it. Never zoom on an inside view. */
export function needsInspection(bounds:Box3,view:View,frame:ClearFrame){
  const {width,height,top,bottom}=frame
  if(bounds.isEmpty()||view.ortho||width<=0||bottom<=top||height<=0)return false
  const camera=new PerspectiveCamera(view.fov,width/height,.07,3000)
  camera.position.fromArray(view.eye)
  camera.lookAt(...view.target)
  camera.updateMatrixWorld()
  const rect=new Box3()
  const {min,max}=bounds
  let behind=0
  for(const x of [min.x,max.x])for(const y of [min.y,max.y])for(const z of [min.z,max.z]){
    const p=new Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse)
    if(p.z>=-camera.near){behind++;continue}
    p.applyMatrix4(camera.projectionMatrix)
    rect.expandByPoint(new Vector3((p.x+1)*width/2,(1-p.y)*height/2,0))
  }
  if(behind)return behind===8
  const span=rect.getSize(new Vector3())
  // A hand-sized thumbnail is enough to check a placement. An already
  // readable subject should stay in the player's exact composition.
  const legible=Math.min(96,Math.min(width,bottom-top)*.22)
  if(Math.max(span.x,span.y)<legible)return true
  const visibleW=Math.max(0,Math.min(width,rect.max.x)-Math.max(0,rect.min.x))
  const visibleH=Math.max(0,Math.min(bottom,rect.max.y)-Math.max(top,rect.min.y))
  return visibleW*visibleH<.5*span.x*span.y&&Math.max(span.x/width,span.y/height)<1
}

function direction(view:View,ids:string[],scenes:Scene[]){
  const axis=new Vector3(...view.eye).sub(new Vector3(...view.target))
  let yaw=Math.atan2(axis.x,axis.z)
  let pitch=clamp(Math.atan2(axis.y,Math.hypot(axis.x,axis.z)),.32,.78)
  const members=scenes.flatMap(s=>ids.map(id=>s.site.byId.get(id)).filter(n=>!!n))
  const parent=members[0]?.rest
  if(parent&&members.every(n=>n.rest===parent)){
    const host=scenes.map(s=>s.site.byId.get(parent)).find(n=>n)
    if(host){yaw=host.rotation[1]*deg;pitch=.39}
  }
  return new Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
}

/** Fit a sphere in the unobscured band of the perspective frustum. A change
 * of angle for a blocked view leaves that fit intact. The eye stays put when
 * tilting the optical axis below the subject to clear the bottom panel. */
export function detailView(scenes:SceneView[],ids:string[],view:View,frame:ClearFrame):View|undefined{
  const box=previewBounds(scenes,ids),radius=diagonal(box)/2
  const {width,height,top,bottom}=frame
  if(box.isEmpty()||!(radius>0)||!(width>0&&height>0&&bottom>top))return
  const target=box.getCenter(new Vector3()),aspect=width/height
  const fov=clamp(view.fov,32,58),slope=Math.tan(fov*deg/2)
  const upper=Math.atan((1-2*top/height)*slope)
  const lower=Math.atan((1-2*bottom/height)*slope)
  const tilt=(upper+lower)/2
  const half=Math.min((upper-lower)/2,Math.atan(aspect*slope*Math.cos(tilt)))
  // Keep the nearest corner beyond the actual near clip, even for miniatures.
  const distance=Math.max(.15,radius+.08,radius/Math.sin(half*.69))
  if(distance>2199)return
  const eye=target.clone().addScaledVector(direction(view,ids,scenes),distance)
  const shot=focusShot({eye:eye.toArray(),target:target.toArray(),aspect,fov},ids,scenes)
  const actual=new Vector3(...shot.eye),forward=target.clone().sub(actual).normalize()
  const right=forward.clone().cross(new Vector3(0,1,0)).normalize()
  const pitch=Math.asin(-forward.y)
  forward.applyAxisAngle(right,-clamp(tilt,.04-pitch,1.52-pitch))
  return {...shot,target:actual.addScaledVector(forward,distance).toArray()}
}
