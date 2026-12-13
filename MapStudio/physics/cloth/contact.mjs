// 距离在可见的三角面或绳段上求。w 是材料点重心坐标，t 是胶囊轴上的参数。
export const sub = (a,b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]]
export const add = (a,b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]]
export const mul = (v,s) => [v[0]*s,v[1]*s,v[2]*s]
export const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
export const norm = v => Math.sqrt(dot(v,v))
export const mix = (a,b,t) => t===1 ? b.slice() : add(a,mul(sub(b,a),t))
export const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
const clamp = x => Math.max(0,Math.min(1,x))

function edgePair(p,q,a,b) {
  const u=sub(q,p), v=sub(b,a), r=sub(p,a)
  const uu=dot(u,u), vv=dot(v,v), uv=dot(u,v), ur=dot(u,r), vr=dot(v,r)
  const det=uu*vv-uv*uv
  let s=det>1e-14*uu*vv ? clamp((uv*vr-vv*ur)/det) : 0
  const t=vv>0 ? clamp((uv*s+vr)/vv) : 0
  s=uu>0 ? clamp((uv*t-ur)/uu) : 0
  const delta=sub(mix(p,q,s),mix(a,b,t))
  return {w:[1-s,s],t,delta,d2:dot(delta,delta)}
}

export function closest(p,q,r,a,b) {
  if (!r) return edgePair(p,q,a,b)
  const u=sub(q,p), v=sub(r,p), n=cross(u,v), nn=dot(n,n)
  let best
  // 若最近点在面内部，轴段要么穿面，要么至少有一个端点投影到面内，
  // 或与面平行，此时面边也能取得相同距离。退化面直接走三条边。
  if (nn>1e-24) {
    const da=dot(sub(a,p),n), db=dot(sub(b,p),n)
    for (const t of da*db<0 ? [da/(da-db),0,1] : [0,1]) {
      const h=sub(mix(a,b,t),p)
      const y=dot(cross(h,v),n)/nn, z=dot(cross(u,h),n)/nn
      if (y<0 || z<0 || y+z>1) continue
      const delta=mul(n,-dot(n,h)/nn), d2=dot(delta,delta)
      if (!best || best.d2>d2) best={w:[1-y-z,y,z],t,delta,d2}
    }
  }
  const pts=[p,q,r]
  for (let i=0;i<3;i++) {
    const j=(i+1)%3, hit=edgePair(pts[i],pts[j],a,b)
    if (!best || hit.d2<best.d2) {
      const w=[0,0,0]
      w[i]=hit.w[0]; w[j]=hit.w[1]
      hit.w=w
      best=hit
    }
  }
  return best
}

function project(item,face,c,hit,depth) {
  const {x,old,inv,friction}=item
  const {w,t,delta,d2}=hit
  let denom=0, past=mul(mix(c.prevA,c.prevB,t),-1)
  for (let i=0;i<face.length;i++) {
    const k=face[i]
    past=add(past,mul(old[k],w[i]))
    denom+=inv[k]*w[i]*w[i]
  }
  // 固定点优先。只剩几乎为零的可动权重时，不能把整片布弹飞。
  if (denom<1e-12) return
  const distance=Math.sqrt(d2), prevDist=norm(past)
  const n=distance>1e-10 ? mul(delta,1/distance) :
    prevDist>1e-10 ? mul(past,1/prevDist) : [1,0,0]
  const tangent=sub(past,mul(n,dot(past,n)))
  const corr=add(mul(n,depth),mul(tangent,Math.min(1,friction*depth/(norm(tangent)+1e-14))))
  for (let i=0;i<face.length;i++) {
    const k=face[i], scale=Math.min(2,inv[k]*w[i]/denom)
    if (scale>0) x[k]=add(x[k],mul(corr,scale))
  }
}

// 迭代阶段只投影，输出阶段重测，避免把迭代中途的穿入量算作最终误差。
export function contacts(item,colliders,ground,report=null) {
  const {x,faces,radius,inv}=item
  if (ground!=null) {
    for (let k=0;k<x.length;k++) {
      const depth=ground+radius-x[k][1]
      if (report) {
        if (depth>report.penetration) {
          report.penetration=depth
          report.worst={collider:'ground',vertex:k}
        }
      } else if (depth>0 && inv[k]) x[k][1]+=depth
    }
  }
  // 粗筛只跳过包围盒分离的物体。最终核查另走一次完整检测。
  const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity]
  if (colliders.length>2 && !report) {
    for (let j=0;j<x.length;j++) for (let i=0;i<3;i++) {
      min[i]=Math.min(min[i],x[j][i]); max[i]=Math.max(max[i],x[j][i])
    }
  }
  for (const c of colliders) {
    const {a,b}=c, limit=radius+c.radius, broad=limit+0.0001
    const lo=a.map((v,i)=>Math.min(v,b[i])-broad)
    const hi=a.map((v,i)=>Math.max(v,b[i])+broad)
    if (colliders.length>2 && !report &&
        (min[0]>hi[0] || min[1]>hi[1] || min[2]>hi[2] ||
         max[0]<lo[0] || max[1]<lo[1] || max[2]<lo[2])) continue
    let touched=false
    outer: for (let j=0;j<faces.length;j++) {
      const face=faces[j], p=x[face[0]], q=x[face[1]], r=x[face[2]]
      for (let i=0;i<3;i++) {
        if (p[i]<lo[i] && q[i]<lo[i] && (!r || r[i]<lo[i])) continue outer
        if (p[i]>hi[i] && q[i]>hi[i] && (!r || r[i]>hi[i])) continue outer
      }
      const hit=closest(p,q,r,a,b)
      const depth=limit-Math.sqrt(hit.d2)
      if (report) {
        if (depth>=-0.0001) touched=true
        if (depth>report.penetration) {
          report.penetration=depth
          report.worst={collider:c.id,face:j,weights:hit.w,t:hit.t}
        }
      } else if (depth>0) {
        item.hits.add(c.id)
        project(item,face,c,hit,depth)
      }
    }
    if (touched) report.touching.push(c.id)
  }
}
