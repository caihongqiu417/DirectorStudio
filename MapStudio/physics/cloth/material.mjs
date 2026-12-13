import { sub, mul, cross, norm } from './contact.mjs'

export function check(condition,reason) {
  if (!condition) throw new Error('cloth: '+reason)
}
export function vector(v,n=3) {
  check(Array.isArray(v) && v.length===n && v.every(Number.isFinite),'expected finite vector of size '+n)
  return v.slice()
}
export function scalar(x,min=0) {
  check(Number.isFinite(x) && x>=min,'expected scalar >= '+min)
  return x
}
export function named(values) {
  const m=new Map()
  for (const v of values) {
    check(typeof v.id==='string' && v.id.length && !m.has(v.id),'invalid or repeated id '+v.id)
    m.set(v.id,v)
  }
  return m
}

export function material(spec) {
  const {id,kind,vertices,pins=[]}=spec
  const rope=kind==='rope'
  check(rope || kind==='cloth','unknown material '+kind)
  const x=vertices.map(v=>vector(v)), n=x.length
  check(n>=(rope ? 2 : 3),'too few vertices')
  const valid=i=>Number.isInteger(i) && i>=0 && i<n
  const faces=rope ? x.slice(1).map((_,i)=>[i,i+1]) : spec.triangles
  const density=scalar(spec.density??(rope ? 0.08 : 0.32),1e-8)
  const stretch=scalar(spec.compliance??(rope ? 1e-5 : 0.00005))
  const bend=spec.bendCompliance===null ? null : scalar(spec.bendCompliance??(rope ? 0.1 : 0.045))
  const mass=x.map(()=>0), links=[], edges=new Map(), seen=new Set()
  function link(a,b,soft,isBend=false) {
    if (soft==null) return
    const d=sub(x[a],x[b]), rest=norm(d)
    check(rest>1e-8,'zero rest length')
    links.push({a,b,rest,soft,isBend,dir:mul(d,1/rest),lambda:0})
  }
  for (const f of faces) {
    check(Array.isArray(f) && f.length===(rope ? 2 : 3) && f.every(valid),'bad primitive')
    const [a,b,c]=f
    if (rope) {
      const half=norm(sub(x[b],x[a]))*density/2
      mass[a]+=half; mass[b]+=half
      link(a,b,stretch)
      if (a>0) link(a-1,b,bend,true)
    } else {
      const key=[...f].sort((a,b)=>a-b).join(',')
      check(!seen.has(key),'duplicate triangle')
      seen.add(key)
      const area=norm(cross(sub(x[b],x[a]),sub(x[c],x[a])))/2
      check(area>1e-12,'zero area')
      for (let i=0;i<3;i++) {
        const j=f[i], k=f[(i+1)%3], other=f[(i+2)%3]
        mass[j]+=area*density/3
        const edge=Math.min(j,k)*n+Math.max(j,k)
        if (!edges.has(edge)) {
          edges.set(edge,other)
          link(j,k,stretch)
        } else {
          check(edges.get(edge)!==null,'non-manifold edge')
          link(edges.get(edge),other,bend,true)
          edges.set(edge,null)
        }
      }
    }
  }
  check(mass.every(m=>m>0 && Number.isFinite(m)),'isolated or invalid vertex')
  const pinned=new Set()
  for (const p of pins) {
    check(valid(p.index) && !pinned.has(p.index),'invalid or repeated pin')
    pinned.add(p.index)
  }
  return {id,kind,faces,x,pins,links,inv:mass.map((m,i)=>pinned.has(i)?0:1/m),
    v:x.map(()=>[0,0,0]),rest:x.map(p=>p.slice()),hits:new Set(),
    radius:scalar(spec.radius??(rope?0.012:0.005),1e-6),
    friction:scalar(spec.friction??0.35),damping:scalar(spec.damping??2.1)}
}

// 每个子步清空 λ，子步内多轮投影共用 λ。逆质量为零的点由绑定驱动。
export function solveLinks(item,h,reverse) {
  const {x,inv,links}=item
  for (let i=0;i<links.length;i++) {
    const l=links[reverse ? links.length-1-i : i]
    const {a,b,rest,soft}=l, w=inv[a]+inv[b]
    if (w===0) continue
    const p=x[a], q=x[b], dx=p[0]-q[0], dy=p[1]-q[1], dz=p[2]-q[2]
    const len=Math.sqrt(dx*dx+dy*dy+dz*dz), alpha=soft/(h*h)
    const step=(rest-len-alpha*l.lambda)/(w+alpha)
    l.lambda+=step
    // 预测位置已与上一步分离，可就地更新，避免每条边分配临时向量。
    const scale=len>1e-12 ? step/len : 0
    const cx=scale ? dx*scale : l.dir[0]*step
    const cy=scale ? dy*scale : l.dir[1]*step
    const cz=scale ? dz*scale : l.dir[2]*step
    p[0]+=inv[a]*cx; p[1]+=inv[a]*cy; p[2]+=inv[a]*cz
    q[0]-=inv[b]*cx; q[1]-=inv[b]*cy; q[2]-=inv[b]*cz
  }
}

export function measure(item,targets,h) {
  const {links,x,pins,kind}=item
  const result={penetration:0,worst:null,touching:[],hits:[...item.hits],
    pinError:0,maxStretch:0,maxCompression:0,peakEdgeForce:0}
  let total=0, pathLength=0
  for (const l of links) {
    if (l.isBend) continue
    const len=norm(sub(x[l.a],x[l.b])), strain=len/l.rest-1
    total+=l.rest
    pathLength+=len
    result.maxStretch=Math.max(result.maxStretch,strain)
    result.maxCompression=Math.max(result.maxCompression,-strain)
    result.peakEdgeForce=Math.max(result.peakEdgeForce,-l.lambda/(h*h))
  }
  pins.forEach((p,i)=>{
    result.pinError=Math.max(result.pinError,norm(sub(targets[i],x[p.index])))
  })
  if (kind==='rope') {
    result.restLength=total
    result.endDistance=norm(sub(x[0],x.at(-1)))
    result.pathLength=pathLength
    result.detour=pathLength-result.endDistance
    result.strain=pathLength/total-1
  }
  return result
}
