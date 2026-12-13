import {Quaternion,Vector3,type Object3D} from 'three'

export const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
export const world=(b:Object3D)=>b.getWorldPosition(v())
export const rot=(b:Object3D)=>b.getWorldQuaternion(new Quaternion())
export const setRotation=(b:Object3D,q:Quaternion)=>b.quaternion.copy(rot(b.parent!).invert().multiply(q))
const axis=(a:Vector3,b:Vector3)=>b.clone().sub(a).normalize()

/** 在世界空间内求膝或肘。分开设世界姿态，避免父关节变化被重复计入。 */
export function chain(top:Object3D,mid:Object3D,end:Object3D){
  function aim(node:Object3D,child:Object3D,target:Vector3){
    const p=world(node)
    const delta=new Quaternion().setFromUnitVectors(axis(p,world(child)),axis(p,target))
    setRotation(node,delta.multiply(rot(node)))
  }
  function bend(){
    const p=world(top)
    return world(mid).sub(p).projectOnPlane(axis(p,world(end))).normalize()
  }
  function solve(target:Vector3,pole:Vector3,soft=0){
    const p=world(top),m=world(mid),e=world(end)
    const a=p.distanceTo(m),b=m.distanceTo(e)
    const dir=axis(p,target)
    const max=(a+b)*(.99995-.008*soft)
    let d=Math.max(Math.abs(a-b)+.0001,p.distanceTo(target))
    // 手触及伸展极限时逐渐降速。承重脚的目标已由髋高保证可达。
    const band=.12*max*soft
    if(soft&&d>max-band)d=max-band*Math.exp((max-band-d)/band)
    d=Math.min(max,d)
    const along=(a*a-b*b+d*d)/(2*d)
    pole.projectOnPlane(dir)
    if(pole.lengthSq()<1e-9)pole.copy(bend()).projectOnPlane(dir)
    const joint=p.clone().addScaledVector(dir,along)
      .addScaledVector(pole.normalize(),Math.sqrt(Math.max(0,a*a-along*along)))
    aim(top,mid,joint)
    aim(mid,end,p.addScaledVector(dir,d))
  }
  return {top,mid,end,bend,solve}
}
