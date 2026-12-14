import {add,sub,dot,mul,norm,mix} from '../../../cloth/contact.mjs'
const need=(ok,msg)=>{if(!ok)throw Error(msg)}
const finite=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)
const joint=(a,t,frame)=>frame.actors.find(item=>item.id===a)?.joints?.[t]

// In every pose, bound the measured surface by one capsule parallel to the
// sampled bone. Use a shared dimensionless interval for all poses, including
// authored changes in segment length. Endpoints may extend beyond the bone.
export function enclose(frames,{actor,start,end},points,margin=0){
  need(Number.isFinite(margin)&&margin>=0&&frames.length,'缺少骨骼采样或接触余量无效')
  let count=null,r2=0
  const stations=frames.map((frame,t)=>{
    const a=joint(actor,start,frame),b=joint(actor,end,frame)
    need(finite(a)&&finite(b),'缺少碰撞骨段')
    const axis=sub(b,a),length=norm(axis)
    need(length>1e-6,'碰撞骨段长度为零')
    const unit=mul(axis,1/length)
    const samples=points(t)
    count??=samples.length
    need(count>0&&samples.length===count,'蒙皮采样不完整')
    return samples.map(p=>{
      need(finite(p),'蒙皮坐标无效')
      const d=sub(p,a),s=dot(d,unit),radial=Math.max(0,dot(d,d)-s*s)
      r2=Math.max(r2,radial)
      return {length,s,radial}
    })
  })
  const radius=Math.sqrt(r2)+margin
  need(radius>1e-6,'没有可测量的表面厚度')
  let left=Infinity,right=-Infinity
  for(const ring of stations)for(const {length,s,radial} of ring){
    const reach=Math.sqrt(Math.max(0,radius*radius-radial))
    left=Math.min(left,(s+reach)/length)
    right=Math.max(right,(s-reach)/length)
  }
  if(left>right)left=right=(left+right)/2
  return {actor,start,end,left,right,radius,samples:count}
}

// Bake helper endpoints into the existing portable take format. These joints
// only supply the cloth backend. Existing animated joints retain their keys.
export function bind(project,id,fit){
  const {actor,start,end,left,right,radius}=fit
  const cloth=project.systems.cloth
  const collider=cloth.colliders.find(c=>c.id===id)
  need(collider?.actor===actor&&actor&&start&&end&&
    [left,right,radius].every(Number.isFinite)&&radius>0&&left<=right,'碰撞骨段与演员不匹配')
  const jointA='cloth/'+id+'/a',jointB='cloth/'+id+'/b'
  const patches=project.frames.map(frame=>{
    const hand=frame.actors.find(item=>item.id===actor)
    const j=hand?.joints
    need(finite(j?.[start])&&finite(j?.[end])&&!Object.hasOwn(j,jointA)&&!Object.hasOwn(j,jointB),
      '校准关节重名或骨架不匹配')
    return {j,a:mix(j[start],j[end],left),b:mix(j[start],j[end],right)}
  })
  for(const {j,a,b} of patches){j[jointA]=a;j[jointB]=b}
  delete collider.a;delete collider.b
  Object.assign(collider,{jointA,jointB,radius})
}
