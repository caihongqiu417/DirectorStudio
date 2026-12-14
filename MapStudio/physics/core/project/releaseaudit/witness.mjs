// Double-precision closest pair on two captured triangles. Scene units are metres.
const minus=(a,b)=>a.map((x,i)=>x-b[i])
const step=(p,v,t)=>p.map((x,i)=>x+t*v[i])
const dot=(x,y)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2]
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
const vector=v=>Array.isArray(v)&&v.length===3&&[...v].every(Number.isFinite)
const bounded=t=>Math.min(1,Math.max(0,t))
export function trianglePair(left,right) {
  for (const tri of [left,right]) {
    if (!Array.isArray(tri)||tri.length!==3||![...tri].every(vector)) throw Error('三角面缺失')
  }
  let best=Infinity,points,through=false
  const update=(a,b,reversed=false)=>{
    const e=minus(a,b), d=dot(e,e)
    if (d<best) {best=d;points=reversed?[b,a]:[a,b]}
  }
  for (const [a,b,reverse] of [[left,right,false],[right,left,true]]) {
    const u=minus(b[1],b[0]),v=minus(b[2],b[0]),n=cross(u,v),nn=dot(n,n)
    const inside=p=>{
      const i=dot(cross(p,v),n),j=dot(cross(u,p),n)
      return i>=0&&j>=0&&i+j<=nn
    }
    if (nn<1e-32) continue
    for(let i=0;i<3;i++) {
      const p=a[i],d=minus(p,b[0]),edge=minus(a[(i+1)%3],p)
      if (inside(d)) update(p,step(p,n,-dot(d,n)/nn),reverse)
      const den=dot(edge,n)
      if(den===0) continue
      const k=-dot(d,n)/den
      if(k>=0&&k<=1&&inside(step(d,edge,k))) {
        const pt=step(p,edge,k)
        update(pt,pt)
        through=true
      }
    }
  }
  for(let i=0;i<3;i++) for(let j=0;j<3;j++) {
    const p=left[i],q=right[j],u=minus(left[(i+1)%3],p),v=minus(right[(j+1)%3],q)
    const w=minus(p,q),uu=dot(u,u),vv=dot(v,v),uv=dot(u,v),uw=dot(u,w),vw=dot(v,w)
    update(p,step(q,v,vv?bounded(vw/vv):0))
    update(step(p,u,uu?bounded(-uw/uu):0),q)
    const det=uu*vv-uv*uv
    if(det<=1e-32) continue
    const s=(uv*vw-vv*uw)/det, t=(uu*vw-uv*uw)/det
    if(s>=0&&s<=1&&t>=0&&t<=1) update(step(p,u,s),step(q,v,t))
  }
  if(!Number.isFinite(best)) throw Error('无法核对三角面')
  return {mm:Math.sqrt(best)*1000,points,through}
}

export function verifyGap(m) {
  if(!Number.isSafeInteger(m?.pairs)||m.pairs<0) throw Error('缺少相交对数')
  if(m.mm===undefined) {
    if(m.pairs || m.witness || !(Number.isFinite(m.lowerMm)&&m.lowerMm>0)) throw Error('距离下界无效')
    return null
  }
  if (!Number.isFinite(m.mm)||m.mm<0||m.lowerMm!==undefined||m.witness?.length!==2) throw Error('缺少三角面依据')
  for(const face of m.witness) {
    if(!Number.isSafeInteger(face.index)||face.index<0||typeof face.material!=='string') throw Error('缺少材质或面编号')
  }
  const observed=trianglePair(...m.witness.map(f=>f.vertices))
  if(Math.abs(m.mm-observed.mm)>1e-5||Boolean(m.pairs)!==observed.through) throw Error('面间距离或相交标记失配')
  return observed
}
