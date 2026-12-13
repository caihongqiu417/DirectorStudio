import {PerspectiveCamera,Vector3,Vector2,Plane,Raycaster} from 'three'
import type {Point} from '../../sdk/model'
export function lens(w:number,h:number,angle:number,fov=35){
  const cam=new PerspectiveCamera(fov,w/h,.05,100)
  cam.position.set(9*Math.sin(angle),5,9*Math.cos(angle));cam.lookAt(0,.5,0);cam.updateMatrixWorld()
  const plane=new Plane(new Vector3(0,1,0),0)
  return {
    projectPoint(p:Point){
      const q=new Vector3(p.x,p.y,p.z).project(cam)
      return Math.abs(q.z)>1?null:{x:(1+q.x)*w/2,y:(1-q.y)*h/2}
    },
    unprojectGround(p:{x:number,y:number},height=0){
      plane.constant=-height
      const ray=new Raycaster();ray.setFromCamera(new Vector2(2*p.x/w-1,1-2*p.y/h),cam)
      return ray.ray.intersectPlane(plane,new Vector3())
    }
  }
}
