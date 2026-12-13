import {worldPoint} from '../../scene/index.mjs'
import {dist,rotate} from '../../actors/math.mjs'
import {check,vec,positive} from './tracks.mjs'

const roles=['hand','seat','back']
export const kinds=['grass','soil','water']

export function supportOf(body,source,binding,auto,mode,warn){
  const id=body.id,box=body.proxies[binding.proxy??0]
  const top=auto&&body.anchors.some(a=>a.kind==='support'&&a.worldNormal?.[1]>.99&&
    box?.kind==='box'&&Math.abs(a.position[1]-box.position[1]-box.size[1]/2)<.025)
  const supports=binding.supports??(auto?source.supports??(roles.includes(source.kind)?[source.kind]:top?['hand']:[]):[])
  check(Array.isArray(supports)&&supports.every(k=>roles.includes(k)),id+' 的支撑用途只能为 hand、seat 或 back')
  if(!supports.length)return
  if(box?.kind!=='box'||box.size.some(v=>!positive(v))||body.proxies.length>1&&binding.proxy==null){
    warn('missing-support',id,'需要一个明确的盒形代理作为支撑面，请指定 proxy 序号')
    return
  }
  // actor.activeAt overlays body transforms by ID. A prop pivot at the base
  // must not replace a box centre higher up the same static prop.
  const centered=dist(body.position,box.position)<1e-7&&
    Math.abs(body.rotation.reduce((v,n,i)=>v+n*box.rotation[i],0))>1-1e-9
  if(!centered&&mode!=='static'){
    warn('moving-offset',id,'移动支撑面的原点不在盒心，请提供居中代理。保留原动作')
    return
  }
  return {id:centered?id:JSON.stringify(['support',id,box.id]),sourceBody:id,
    position:box.position,rotation:box.rotation,halfExtents:box.size.map(v=>v/2),supports}
}

function rectangle(body,mesh){
  const box=body.proxies.length===1?body.proxies[0]:null
  const useBox=box?.kind==='box'
  if(!useBox&&(!mesh?.min||!mesh.max))return
  const pose=useBox?{...box,scale:[1,1,1]}:body
  const up=rotate(pose.rotation,[0,1,0]),x=rotate(pose.rotation,[1,0,0])
  if(up[1]<.999999||Math.min(Math.abs(x[0]),Math.abs(x[2]))>1e-7)return
  const lo=useBox?box.size.map(v=>-v/2):mesh.min
  const hi=useBox?box.size.map(v=>v/2):mesh.max
  if(!useBox&&Math.abs(hi[1]-lo[1])*Math.abs(body.scale[1])>1e-4)return
  const a=worldPoint(pose,[lo[0],hi[1],lo[2]]),b=worldPoint(pose,hi)
  return {bounds:[Math.min(a[0],b[0]),Math.min(a[2],b[2]),Math.max(a[0],b[0]),Math.max(a[2],b[2])],y:a[1]}
}

export function fieldOf(body,source,binding,auto,mesh,mode,warn){
  const id=body.id,explicit=binding.surface
  if(explicit===false||!explicit&&(!auto||!kinds.includes(source.kind)))return
  if(mode!=='static'){
    warn('moving-field',id,'环境区域需要静止，已略过移动表面')
    return
  }
  const region=rectangle(body,mesh)
  const result={kind:source.kind,...region,...explicit,id}
  if(result.y==null||!result.bounds){
    warn('missing-region',id,'无法确定水平区域，请提供 bounds 和 y')
    return
  }
  if(!explicit?.bounds)warn('approx-region',id,'环境按水平外接矩形估算，未裁剪岸线或孔洞')
  return result
}

export function validField(field,warn){
  const {bounds:b,id,kind,cell=.05,y=0}=field
  check(kinds.includes(kind)&&vec(b,4)&&Number.isFinite(y)&&positive(cell)&&b[2]>b[0]&&b[3]>b[1],
    id+' 需要有效的水面、草地或土地区域及网格尺寸')
  if((Math.max(2,Math.ceil((b[2]-b[0])/cell))+1)*(Math.max(2,Math.ceil((b[3]-b[1])/cell))+1)>262144){
    warn('large-region',id,'环境网格超出容量。请指定镜头附近的 bounds 或增大 cell')
    return false
  }
  if(kind==='water'&&field.depth==null)warn('default-depth',id,'未给出水深，按环境模块默认 0.35 米试算')
  if(kind==='water'&&field.depth!=null)check(positive(field.depth),id+' 水深需要正数')
  return true
}
