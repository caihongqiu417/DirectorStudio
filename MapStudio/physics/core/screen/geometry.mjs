// Convert scene proxies (already in world metres, xyzw) into independent draw calls.
// A composite has several draw calls but a single physical id for contact diagnostics.
import {rotate,product,add} from '../../rigid/math.mjs'

const positive=x=>Number.isFinite(x)&&x>0
const vec=(p,n)=>Array.isArray(p)&&p.length===n&&p.every(Number.isFinite)
const size3=p=>vec(p,3)&&p.every(positive)

function primitive(p){
  const kind=p.type??p.kind
  const type=kind==='ball'?'sphere':kind
  const size=p.size??(size3(p.halfExtents)?p.halfExtents.map(x=>x*2):null)
  if(type==='box'&&size3(size))return {type,size:[...size]}
  if(type==='sphere'){
    const radius=p.radius??(size3(size)?Math.max(...size)/2:null)
    if(positive(radius))return {type,radius}
  }
  if(type==='cylinder'){
    const radius=p.radius??size?.[0]/2,height=p.height??size?.[1]
    if(positive(radius)&&positive(height))return {type,radius,height}
  }
}

export function renderBodies(bodies,problems=new Set()){
  const out=[]
  for(const b of bodies??[]){
    const proxies=b.proxies?.length?b.proxies:null
    const simple=b.shape??(b.halfExtents?{type:'box',halfExtents:b.halfExtents}:null)
    const parts=proxies??(b.shapes?.length?b.shapes:simple?[simple]:[])
    if(!parts.length){
      if(b.collision!=='none')problems.add('缺少可画的碰撞形状，已跳过 '+b.id)
      continue
    }
    for(const [index,p] of parts.entries()){
      const proxyId=proxies?p?.id??b.id+'/proxy/'+index:parts.length>1?b.id+'/part/'+index:undefined
      const name=proxyId??b.id
      const shape=p&&primitive(p)
      if(!shape){
        problems.add('无法绘制形状或尺寸无效 '+name+'（'+(p?.kind??p?.type??'未知')+'）')
        continue
      }
      let position=proxies?p.position:b.position
      const q=(proxies?p.rotation:b.rotation)??[0,0,0,1]
      const norm=vec(q,4)?Math.hypot(...q):0
      if(!vec(position,3)||!positive(norm)){
        problems.add('世界位置或旋转无效，已跳过 '+name)
        continue
      }
      let rotation=q.map(x=>x/norm)
      // In a rigid-only take the collider offset and orientation are local.
      // Never compose these again for a scene proxy, even if it has metadata.
      if(!proxies){
        const length=vec(p.rotation,4)?Math.hypot(...p.rotation):0
        if((p.offset!=null&&!vec(p.offset,3))||(p.rotation!=null&&!positive(length))){
          problems.add('局部偏移或旋转无效，已跳过 '+name)
          continue
        }
        if(p.offset)position=add(position,rotate(rotation,p.offset))
        if(p.rotation)rotation=product(rotation,p.rotation.map(x=>x/length))
      }
      const flat=shape.type==='box'&&Math.hypot(rotation[0],rotation[2])<1e-6
      const plane=flat&&shape.size[0]>5&&shape.size[2]>5&&Math.abs(position[1]+shape.size[1]/2)<1e-5
      const ground=p.ground??b.ground??(flat&&(b.collision==='floor'||plane))
      out.push({id:b.id,...(proxies&&{proxyId}),mode:b.mode,ground,position:[...position],rotation,shape})
    }
  }
  return out
}
