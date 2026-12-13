// 双边段对面查询。线段可穿过面内部，端点采样不足以判交。
import { closest, sub, add, mul, dot, mix, norm, cross } from '../contact.mjs'

const epsilon=1e-9 // m，仅抵消浮点舍入
function primitive(p,q,r,index) {
  const s=r??p
  return {p,q,r,index,
    x:Math.min(p[0],q[0],s[0]),y:Math.min(p[1],q[1],s[1]),z:Math.min(p[2],q[2],s[2]),
    X:Math.max(p[0],q[0],s[0]),Y:Math.max(p[1],q[1],s[1]),Z:Math.max(p[2],q[2],s[2])}
}

// 低模和布片按局部面序划分。子树的下界同时约束最小距离和所有相交对。
function tree(list,i=0,j=list.length) {
  if (j-i===1) return list[i]
  const h=(i+j)>>1,a=tree(list,i,h),b=tree(list,h,j)
  return {a,b,x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),z:Math.min(a.z,b.z),
    X:Math.max(a.X,b.X),Y:Math.max(a.Y,b.Y),Z:Math.max(a.Z,b.Z)}
}
function bound(a,b) {
  const x=Math.max(0,a.x-b.X,b.x-a.X),y=Math.max(0,a.y-b.Y,b.y-a.Y),z=Math.max(0,a.z-b.Z,b.z-a.Z)
  return x*x+y*y+z*z
}
const span=b=>b.X-b.x+b.Y-b.y+b.Z-b.z

// 仅对进入窄相的面预计算边与投影基。比较过程中不为每个候选分配最近点。
function prepare(f) {
  if (f.edges) return
  const {p,q,r}=f
  f.edges=[p,q,r].map((a,i)=>{
    const v=sub([q,r,p][i],a)
    return {a,v,len:dot(v,v)}
  })
  const u=f.edges[0].v, v=sub(r,p), n=cross(u,v)
  const nn=dot(n,n)
  if (nn<=1e-24) return
  f.normal=mul(n,1/Math.sqrt(nn))
  f.s=mul(cross(v,n),1/nn)
  f.t=mul(cross(n,u),1/nn)
}
function inside(f,x,y,z) {
  const {s,t}=f
  const u=x*s[0]+y*s[1]+z*s[2],v=x*t[0]+y*t[1]+z*t[2]
  return u>=0 && v>=0 && u+v<=1
}
function height(f,v) {
  const {normal:n,p}=f
  return (v[0]-p[0])*n[0]+(v[1]-p[1])*n[1]+(v[2]-p[2])*n[2]
}
function projected(f,e,h,k,best) {
  const {a,v}=e
  const x=a[0]-f.p[0],y=a[1]-f.p[1],z=a[2]-f.p[2]
  if (h*k<0) {
    const t=h/(h-k)
    if (inside(f,x+t*v[0],y+t*v[1],z+t*v[2])) return 0
  }
  return h*h<best && inside(f,x,y,z) ? h*h : best
}
function faceTests(f,g,best) {
  if (!f.normal) return best
  const a=height(f,g.p),b=height(f,g.q),c=height(f,g.r)
  best=projected(f,g.edges[0],a,b,best)
  best=projected(f,g.edges[1],b,c,best)
  return projected(f,g.edges[2],c,a,best)
}
const clamp=x=>Math.max(0,Math.min(1,x))
function edgeDistance(a,b) {
  const u=a.v,v=b.v,uu=a.len,vv=b.len,uv=dot(u,v)
  const x=a.a[0]-b.a[0],y=a.a[1]-b.a[1],z=a.a[2]-b.a[2]
  const ur=u[0]*x+u[1]*y+u[2]*z, vr=v[0]*x+v[1]*y+v[2]*z
  const det=uu*vv-uv*uv
  let s=det>1e-14*uu*vv ? clamp((uv*vr-vv*ur)/det) : 0
  const t=vv>0 ? clamp((uv*s+vr)/vv) : 0
  s=uu>0 ? clamp((uv*t-ur)/uu) : 0
  return (x+s*u[0]-t*v[0])**2+(y+s*u[1]-t*v[1])**2+(z+s*u[2]-t*v[2])**2
}
function squared(a,b) {
  prepare(a)
  prepare(b)
  let d2=faceTests(a,b,Infinity)
  if (d2===0) return 0
  d2=faceTests(b,a,d2)
  if (d2===0) return 0
  for (let i=0;i<3;i++) for (let j=0;j<3;j++)
    d2=Math.min(d2,edgeDistance(a.edges[i],b.edges[j]))
  return d2
}

function trianglePair(a,b) {
  let best
  function edge(f,p,q,flip) {
    const {d2,t,delta}=closest(f.p,f.q,f.r,p,q)
    if (!best || d2<best.d2) best={d2,t,delta,p,q,flip}
    return d2<=epsilon*epsilon
  }
  edge(a,b.p,b.q,false) || edge(a,b.q,b.r,false) || edge(a,b.r,b.p,false) ||
    edge(b,a.p,a.q,true) || edge(b,a.q,a.r,true) || edge(b,a.r,a.p,true)
  return best
}

function project(v,b) {
  const d=sub(b.q,b.p), len=dot(d,d)
  const t=len ? Math.max(0,Math.min(1,dot(sub(v,b.p),d)/len)) : 0
  const p=mix(b.p,b.q,t)
  return {p,t,d:norm(sub(v,p))}
}

// 到有限轴段的距离是凸函数，面上最大值在顶点取得。整个面被包入时
// 仍有轴向净距为负，但与该管壁没有交线。
function tubeRange(a,b,hit,radius) {
  let far=-1,vertex
  for (const p of [a.p,a.q,a.r]) {
    const {d}=project(p,b)
    if (d>far) { far=d; vertex=p }
  }
  hit.far=far
  hit.vertex=vertex
  return Math.max(0,radius-far)
}

function witness(a,b,hit,radius,distance) {
  let axis=mix(hit.p,hit.q,hit.t), face=add(axis,hit.delta)
  const result={skinFace:a.index,itemFace:b.index}
  if (radius>0) {
    if (hit.vertex) {
      if (hit.far<=radius) face=hit.vertex
      else {
        // 从离轴最近点向最远顶点二分，给出落在三角面和圆管上的复核点。
        let lo=0,hi=1
        for (let k=0;k<40;k++) {
          const t=(lo+hi)*.5
          if (project(mix(face,hit.vertex,t),b).d<radius) lo=t
          else hi=t
        }
        face=mix(face,hit.vertex,hi)
      }
    }
    const {p,t,d}=project(face,b)
    result.axisT=t
    axis=add(p,d ? mul(sub(face,p),radius/d) : mul(perpendicular(b),radius))
  }
  result.skinPoint=hit.flip?axis:face
  result.itemPoint=hit.flip?face:axis
  result.distance=distance
  return result
}
function perpendicular(b) {
  const [x,y,z]=sub(b.q,b.p), d=Math.hypot(x,y)
  return d ? [-y/d,x/d,0] : [1,0,0]
}

function query(aRoot,bRoot,radius,pairs) {
  const start=pairs.length
  const faces=new Set(), inside=new Set()
  let minDistance=Infinity,minClearance=Infinity,limit2=Infinity,best
  function visit(a,b) {
    if (a.a || b.a) {
      const splitA=!b.a || (a.a && span(a)>span(b))
      const l=splitA?a.a:b.a,r=splitA?a.b:b.b,other=splitA?b:a
      const dl=bound(l,other),dr=bound(r,other)
      if (dl<=dr && dl<=limit2) splitA?visit(l,b):visit(a,l)
      if (dr<=limit2) splitA?visit(r,b):visit(a,r)
      if (dl>dr && dl<=limit2) splitA?visit(l,b):visit(a,l)
      return
    }
    const hit=b.r ? null : {...closest(a.p,a.q,a.r,b.p,b.q),p:b.p,q:b.q}
    const gap=Math.sqrt(b.r?squared(a,b):hit.d2)-radius
    minClearance=Math.min(minClearance,gap)
    if (gap < -epsilon) inside.add(a.index)
    let distance=gap<0 ? tubeRange(a,b,hit,radius) : gap
    if (distance<=epsilon) {
      distance=0
      faces.add(a.index)
      pairs.push([a.index,b.index])
    }
    if (distance<minDistance) {
      minDistance=distance
      limit2=(distance+radius+epsilon)**2
      best=[a,b,hit]
    }
  }
  visit(aRoot,bRoot)
  if (!best[2]) best[2]=trianglePair(best[0],best[1])
  return {minDistance,minClearance,intersectingFaces:faces.size,intersectingPairs:pairs.length-start,
    insideFaces:inside.size,nearest:witness(...best,radius,minDistance)}
}

function checkedVertices(list) {
  if (!Array.isArray(list) || list.length<2) throw new TypeError('skin: missing vertices')
  for (const v of list) if (!Array.isArray(v) || v.length!==3 || !v.every(Number.isFinite))
    throw new TypeError('skin: invalid vertex')
  return list
}
function triangles(mesh) {
  const v=checkedVertices(mesh.vertices)
  if (!Array.isArray(mesh.triangles) || !mesh.triangles.length) throw new TypeError('skin: empty surface')
  return mesh.triangles.map((f,i)=>{
    if (!Array.isArray(f) || f.length!==3 || !f.every(k=>Number.isInteger(k) && k>=0 && k<v.length))
      throw new RangeError('skin: invalid triangle '+i)
    return primitive(v[f[0]],v[f[1]],v[f[2]],i)
  })
}

export function measureSkin(mesh,item) {
  const {kind,id}=item
  let radius=0,objects
  if (kind==='cloth') objects=triangles(item)
  else if (kind==='rope') {
    radius=item.radius
    if (!(Number.isFinite(radius) && radius>=0)) throw new RangeError('skin: invalid rope radius')
    const v=checkedVertices(item.vertices)
    objects=v.slice(1).map((p,i)=>primitive(v[i],p,null,i))
  } else throw new TypeError('skin: expected cloth or rope')
  const skin=triangles(mesh), groups=new Map()
  if (mesh.materials?.length!==skin.length) throw new TypeError('skin: expected one material per face')
  for (const f of skin) {
    const m=mesh.materials[f.index]
    if (typeof m!=='string' || !m) throw new TypeError('skin: invalid material')
    if (!groups.has(m)) groups.set(m,[])
    groups.get(m).push(f)
  }
  const other=tree(objects),pairs=[],materials=Object.create(null)
  let minDistance=Infinity,minClearance=Infinity,nearest,intersectingFaces=0,insideFaces=0
  for (const [material,group] of groups) {
    const data=materials[material]=query(tree(group),other,radius,pairs)
    if (data.minDistance<minDistance) {
      minDistance=data.minDistance
      nearest={material,...data.nearest}
    }
    minClearance=Math.min(minClearance,data.minClearance)
    intersectingFaces+=data.intersectingFaces
    insideFaces+=data.insideFaces
  }
  return {id,kind,minDistance,minClearance,intersectingFaces,intersectingPairs:pairs.length,
    insideFaces,nearest,materials,pairs}
}
