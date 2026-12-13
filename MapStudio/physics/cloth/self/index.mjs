import { add, sub, mul, dot, norm, cross, closest } from '../contact.mjs'

const slack=0.0001, eps=1e-10
const unit=v=>mul(v,1/norm(v))

// 三角形的 AABB 在平整网格上常重叠。沿面法线及面内三条边的外法线再剔除。
// 这里读取本轮已修正的坐标，下一轮重新建盒。
function separated(a,b,limit,swept) {
  if (a.f.length===2) return false
  const x=a.m.x,y=b.m.x,p=x[a.f[0]],q=x[a.f[1]],r=x[a.f[2]]
  const u=sub(q,p),v=sub(r,p),n=cross(u,v)
  function outside(origin,axis) {
    const bound=limit*norm(axis), d=dot(origin,axis)
    let gap=Infinity
    for (const k of b.f) {
      gap=Math.min(gap,dot(y[k],axis)-d)
      if (gap<=bound) return false
    }
    if (!swept) return true
    // 扫掠盒上用相同轴验证旧位置。线性运动期间投影区间也分离。
    let base=d
    for (const k of a.f) base=Math.max(base,dot(a.m.old[k],axis))
    if (d+gap<=base+bound) return false
    for (const k of b.f) if (dot(b.m.old[k],axis)<=base+bound) return false
    return true
  }
  return outside(p,n) || outside(p,mul(n,-1)) ||
    outside(p,cross(u,n)) || outside(q,cross(sub(r,q),n)) || outside(p,cross(n,v))
}

// 正反边到面查询涵盖顶点投影、边边最近点和边穿面。
function nearest(a,b) {
  let best
  function query(s,t,flip) {
    const [i,j,k]=s.f, x=s.m.x, y=t.m.x, f=t.f
    for (let l=0;l<(f.length===2?1:3);l++) {
      const r=(l+1)%f.length
      const hit=closest(x[i],x[j],x[k],y[f[l]],y[f[r]])
      if (best && best.d2<=hit.d2) continue
      const w=f.length===2 ? [0,0] : [0,0,0]
      w[l]=1-hit.t
      w[r]=hit.t
      best=flip ? {wa:w,wb:hit.w,d2:hit.d2,delta:mul(hit.delta,-1)}
                : {wa:hit.w,wb:w,d2:hit.d2,delta:hit.delta}
    }
  }
  if (a.f.length===3 || b.f.length===2) query(a,b,false)
  if (b.f.length===3) query(b,a,true)
  return best
}

function oldPoint({f,m},w) {
  let p=[0,0,0]
  for (let i=0;i<f.length;i++) p=add(p,mul(m.old[f[i]],w?w[i]:1/f.length))
  return p
}

// 完全重合时先看原来在哪一侧。无运动信息时取面法线、段叉积或稳定垂线。
function fallback(a,b,past) {
  if (norm(past)>eps) return unit(past)
  const dirs=[]
  for (const {f,m:{x}} of [a,b]) {
    const d=sub(x[f[1]],x[f[0]])
    if (f.length===3) {
      const v=sub(x[f[2]],x[f[0]]), n=cross(d,v)
      if (norm(n)>1e-14) return unit(n)
      if (norm(v)>norm(d)) { dirs.push(v); continue }
    }
    dirs.push(d)
  }
  const [u,v]=dirs, n=cross(u,v)
  if (norm(n)>1e-14) return unit(n)
  const d=norm(u)>norm(v)?u:v
  if (norm(d)<=eps) return [0,1,0]
  return unit(cross(d,Math.abs(d[0])<0.8*norm(d) ? [1,0,0] : [0,1,0]))
}

function weights({f,m},w) {
  let sum=0,max=0
  for (let i=0;i<f.length;i++) {
    const g=m.inv[f[i]]*w[i]
    sum+=g*w[i]
    max=Math.max(max,g)
  }
  return {sum,max}
}

function move({m,f},w,c) {
  for (let i=0;i<f.length;i++) {
    const k=f[i], g=m.inv[k]*w[i]
    if (g) m.x[k]=add(m.x[k],mul(c,g))
  }
}

function separate(a,b,{wa,wb,delta,d2},limit) {
  const past=sub(oldPoint(a,wa),oldPoint(b,wb)), d=Math.sqrt(d2)
  // 预测前后同一对材料点越过彼此，尽量退回原侧。只检查当前最近材料点。
  let crossed=dot(past,delta)<0 && norm(cross(past,delta))<limit*0.25*norm(sub(past,delta))
  let n
  if (crossed || d<=eps) {
    const p={f:a.f,m:{x:a.m.old}},q={f:b.f,m:{x:b.m.old}}
    if (nearest(p,q).d2<=eps*eps) {
      // 子步开始时已经相交。交点在迭代中滑动，不能拿它的旧位置反复翻转法向。
      crossed=false
      if (d<=eps) {
        n=fallback(p,q,[0,0,0])
        if (dot(n,sub(oldPoint(a),oldPoint(b))) < -eps) n=mul(n,-1)
      }
    }
  }
  if (!crossed && d>=limit) return
  const ga=weights(a,wa),gb=weights(b,wb)
  // 极小可动权重会产生极大的点位移。两侧共同限幅，保持自由粒子的动量平衡。
  const denom=Math.max(ga.sum+gb.sum,0.5*ga.max,0.5*gb.max)
  if (!denom) return
  n??=d<=eps ? fallback(a,b,past) : mul(delta,(crossed?-1:1)/d)
  const depth=limit-dot(delta,n), rel=sub(past,delta)
  const tangent=sub(rel,mul(n,dot(rel,n)))
  const mu=Math.min(a.m.friction??0,b.m.friction??0)
  const c=add(mul(n,depth),mul(tangent,Math.min(1,mu*depth/(norm(tangent)+eps))))
  move(a,wa,mul(c,1/denom))
  move(b,wb,mul(c,-1/denom))
}

function bounds(m,f,swept) {
  const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity]
  for (const k of f) {
    const x=m.x[k],o=swept?m.old[k]:x
    for (let i=0;i<3;i++) {
      lo[i]=Math.min(lo[i],x[i],o[i])
      hi[i]=Math.max(hi[i],x[i],o[i])
    }
  }
  const pad=m.radius+(swept?0:slack/2)
  for (let i=0;i<3;i++) { lo[i]-=pad; hi[i]+=pad }
  return {lo,hi}
}

function stats() { return {penetration:0,worst:null,touching:0,locked:0,candidates:0} }
function record(s,a,b,{wa,wb,d2},limit) {
  s.candidates++
  const distance=Math.sqrt(d2),depth=limit-distance
  if (depth < -slack) return
  s.touching++
  if (depth>0 && !weights(a,wa).sum && !weights(b,wb).sum) s.locked++
  if (depth>s.penetration) {
    s.penetration=depth
    s.worst={a:{id:a.m.id,face:a.face,weights:wa},b:{id:b.m.id,face:b.face,weights:wb},distance,limit}
  }
}

export function createContacts(specs,options={}) {
  const self=options.self!==false, inter=options.inter!==false
  const ids=specs.map(s=>s.id)
  function scan(items,report) {
    if (items.length!==ids.length || items.some((m,i)=>m.id!==ids[i])) throw new Error('cloth: contact item mismatch')
    const boxes=[],low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity]
    for (const m of items) for (let face=0;face<m.faces.length;face++) {
      const f=m.faces[face],{lo,hi}=bounds(m,f,!report)
      boxes.push({m,f,face,lo,hi,order:boxes.length})
      for (let k=0;k<3;k++) {
        low[k]=Math.min(low[k],lo[k]); high[k]=Math.max(high[k],hi[k])
      }
    }
    let axis=0
    for (let k=1;k<3;k++) if (high[k]-low[k]>high[axis]-low[axis]) axis=k
    boxes.sort((a,b)=>a.lo[axis]-b.lo[axis] || a.order-b.order)
    for (let i=0;i<boxes.length;i++) {
      const p=boxes[i]
      for (let j=i+1;j<boxes.length;j++) {
        const q=boxes[j]
        if (q.lo[axis]>p.hi[axis]) break
        if (p.lo[0]>q.hi[0] || p.hi[0]<q.lo[0] || p.lo[1]>q.hi[1] ||
            p.hi[1]<q.lo[1] || p.lo[2]>q.hi[2] || p.hi[2]<q.lo[2]) continue
        const same=p.m===q.m
        if (same ? !self || p.f.some(k=>q.f.includes(k)) : !inter) continue
        const a=p.order<q.order?p:q,b=a===p?q:p
        const limit=a.m.radius+b.m.radius, pad=limit+(report?slack:0)
        if (separated(a,b,pad,!report) || separated(b,a,pad,!report)) continue
        const hit=nearest(a,b)
        if (report) {
          record(report,a,b,hit,limit)
          record(same?report.self:report.inter,a,b,hit,limit)
        } else separate(a,b,hit,limit)
      }
    }
  }
  return {
    project(items,h) {
      if (!(h>0 && Number.isFinite(h))) throw new Error('cloth: invalid contact step')
      scan(items,null)
    },
    measure(items) {
      const result={...stats(),self:stats(),inter:stats()}
      scan(items,result)
      return result
    }
  }
}
