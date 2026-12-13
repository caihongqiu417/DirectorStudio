import { Vector3, Quaternion } from 'three'
import { check, worldPoint } from './space.mjs'

export function resolvedProxy(p,t,reference) {
  if (p.local) {
    const size=p.size.map((v,i)=>v*Math.abs(t.scale[i]))
    const result={id:p.id,kind:p.kind,origin:p.origin,size,position:worldPoint(t,p.local),rotation:t.rotation}
    if (p.kind==='sphere') result.radius=Math.max(...size)/2
    return result
  }
  // Exchange obstacles already live in world space. Only the *change*
  // in host pose may be applied. A scaled building needs rebuilt obstacles.
  const ratio=t.scale.map((s,i)=>s/reference.scale[i])
  check(ratio[0]>0 && ratio.every(r=>Math.abs(r-ratio[0])<1e-5),'Rebuild proxies for changed scale '+reference.id)
  const delta=new Quaternion(...t.rotation).multiply(new Quaternion(...reference.rotation).invert())
  const position=new Vector3(...p.position).sub(new Vector3(...reference.position)).multiplyScalar(ratio[0])
    .applyQuaternion(delta).add(new Vector3(...t.position)).toArray()
  const size=p.size.map(x=>x*ratio[0])
  const result={...p,position,rotation:delta.multiply(new Quaternion(...p.rotation)).toArray(),size}
  if (p.kind==='cylinder') result.radius=size[0]/2
  return result
}
