import {add,check,dot} from '../../sdk/assembly-query.js'
import {dist,mid,polygonArea,segmentT,type XZ} from '../../sdk/index.js'

export type Plane={n:XZ,b:number}
export type Face={ring:XZ[],plane:Plane}
const eps=1e-8
export const sub=(a:XZ,b:XZ)=>add(a,b,-1)
export const cross=(a:XZ,b:XZ)=>a[0]*b[1]-a[1]*b[0]
export const signed=(p:XZ[])=>p.reduce((v,a,i)=>v+cross(a,p[(i+1)%p.length]),0)/2
export const unit=(a:XZ,b:XZ):XZ=>{const l=dist(a,b);return [(b[0]-a[0])/l,(b[1]-a[1])/l]}
export const left=([x,z]:XZ):XZ=>[-z,x]
export const evalAt=(f:Plane,p:XZ)=>dot(f.n,p)+f.b
const plane=(n:XZ,p:XZ):Plane=>({n,b:-dot(n,p)})
const opposite=(v:XZ):XZ=>[-v[0],-v[1]]
const key=(v:XZ)=>v.map(x=>Math.round(x*1e7)).join(',')
const difference=(a:Plane,b:Plane):Plane=>({n:sub(a.n,b.n),b:a.b-b.b})

function reduceLine(ring:XZ[]){
  const pts=ring.slice()
  for(let i=pts.length-1;i>=0&&pts.length>=3;i--){
    const a=pts.at(i-1)!,b=pts[(i+1)%pts.length],p=pts[i]
    if(dist(mid(a,b,segmentT(p,a,b)),p)<eps)pts.splice(i,1)
  }
  return pts
}
// The input is already checked by the assembly solver. Ears keep the
// original concavities while each clipping operation remains convex.
function ears(input:XZ[]){
  const p=reduceLine(input),result:XZ[][]=[]
  const side=(a:XZ,b:XZ,q:XZ)=>cross(sub(b,a),sub(q,a))
  while(p.length>3){
    const i=p.findIndex((b,i)=>{
      const a=p.at(i-1)!,c=p[(i+1)%p.length]
      return side(a,b,c)>eps&&!p.some(v=>v!==a&&v!==b&&v!==c&&
        side(a,b,v)>=-eps&&side(b,c,v)>=-eps&&side(c,a,v)>=-eps)
    })
    check(i!==-1,'檐口发生重叠，请缩短出檐或拉开相邻转角。')
    result.push([p.at(i-1)!,p[i],p[(i+1)%p.length]])
    p.splice(i,1)
  }
  result.push(p)
  return result
}

// Both children share each computed intersection. Put a coincident cell
// in one child only, even if the same roof plane occurs under two edges.
function split(p:XZ[],f:Plane):[XZ[],XZ[]]{
  const ds=p.map(q=>evalAt(f,q))
  if(ds.every(x=>x>=-eps))return [p,[]]
  if(ds.every(x=>x<=eps))return [[],p]
  const plus:XZ[]=[],minus:XZ[]=[]
  for(let i=0;i<p.length;i++){
    const j=(i+1)%p.length,a=ds[i],b=ds[j]
    if(a>=-eps)plus.push(p[i])
    if(a<=eps)minus.push(p[i])
    if(a>eps&&b< -eps||b>eps&&a< -eps){
      const q=mid(p[i],p[j],a/(a-b))
      plus.push(q);minus.push(q)
    }
  }
  return [plus,minus]
}

// min(current, max(edge planes)). The segment end planes prevent an
// extended eave from cutting a false valley across a re-entrant corner.
export function lower(cells:Face[],planes:Plane[]){
  const next:Face[]=[]
  for(const cell of cells){
    const {ring,plane:prior}=cell
    const tests=planes.map(f=>difference(f,prior))
    if(tests.some(t=>ring.every(p=>evalAt(t,p)>=-eps))){next.push(cell);continue}
    let patch=ring
    for(const t of tests){
      const [keep,rest]=split(patch,t)
      if(keep.length)next.push({ring:keep,plane:prior})
      patch=rest
      if(!patch.length)break
    }
    if(!patch.length)continue
    let parts:Face[]=[{ring:patch,plane:planes[0]}]
    for(const f of planes.slice(1)){
      parts=parts.flatMap(part=>{
        const [higher,other]=split(part.ring,difference(f,part.plane))
        return [{ring:higher,plane:f},{ring:other,plane:part.plane}].filter(x=>x.ring.length)
      })
    }
    next.push(...parts)
  }
  check(next.length<9000,'转角过密，请减少折线或选择双坡顶。')
  return next
}

// Dissolve internal subdivisions in each plane. Split at T-junctions
// first, then cancel paired half-edges. Never join across a courtyard.
export function dissolve(cells:Face[]){
  const groups=new Map<string,Face[]>(),result:Face[]=[]
  for(const c of cells){
    if(polygonArea(c.ring)<1e-10)continue
    const k=key(c.plane.n)+'/'+Math.round(c.plane.b*1e7)
    if(!groups.has(k))groups.set(k,[])
    groups.get(k)!.push(c)
  }
  for(const group of groups.values()){
    // Intersections from opposite clipping orders can fall on either
    // side of a rounding boundary. Look across neighbouring cells before
    // assigning topology, retaining the original metre coordinates.
    const points=new Map<XZ,number>(),grid=new Map<string,XZ[]>()
    const step=eps*3
    for(const {ring} of group)for(const p of ring){
      const x=Math.floor(p[0]/step),z=Math.floor(p[1]/step)
      let found=false
      for(let u=x-1;u<=x+1&&!found;u++)for(let v=z-1;v<=z+1&&!found;v++){
        found=!!grid.get(u+','+v)?.some(q=>dist(q,p)<step)
      }
      if(found)continue
      const k=x+','+z
      if(!grid.has(k))grid.set(k,[])
      grid.get(k)!.push(p);points.set(p,points.size)
    }
    const coords=Array.from(points.keys())
    const edges=new Map<string,[string,string]>()
    for(const {ring} of group)for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length]
      const cuts=coords.map(p=>({p,t:segmentT(p,a,b)}))
        .filter(v=>dist(v.p,mid(a,b,v.t))<eps*3).sort((x,y)=>x.t-y.t)
      for(let j=1;j<cuts.length;j++){
        const x=String(points.get(cuts[j-1].p)),y=String(points.get(cuts[j].p))
        if(x!==y&&!edges.delete(y+'/'+x))edges.set(x+'/'+y,[x,y])
      }
    }
    const out=new Map<string,string[]>()
    for(const [a,b] of edges.values()){
      if(!out.has(a))out.set(a,[])
      out.get(a)!.push(b)
    }
    while(out.size){
      const start=out.keys().next().value!
      let k=start
      const ring:XZ[]=[]
      do{
        const list=out.get(k)
        check(list?.length,'屋面接缝未闭合，请改变出檐尺寸。')
        ring.push(coords[Number(k)])
        const next=list.pop()!
        if(!list.length)out.delete(k)
        k=next
      }while(k!==start)
      const reduced=reduceLine(ring)
      if(reduced.length>=3&&polygonArea(reduced)>1e-8)result.push({ring:reduced,plane:group[0].plane})
    }
  }
  return result
}

export function planesFor(ring:XZ[],kind:'hip'|'gable'|'flat'){
  check(signed(ring)>eps,'请检查檐口方向。')
  if(kind==='flat')return [{ring,plane:{n:[0,0] as XZ,b:0}}]
  const sides=ring.map((a,i)=>{
    const b=ring[(i+1)%ring.length],u=unit(a,b),n=left(u)
    return {a,b,u,n,len:dist(a,b)}
  })
  let cells=ears(ring).map(p=>({ring:p,plane:{n:[0,0] as XZ,b:1e6}}))
  if(kind==='gable'){
    const {n}=sides.reduce((a,b)=>a.len>b.len?a:b)
    const d=ring.map(p=>dot(n,p))
    cells=lower(cells,[{n,b:-Math.min(...d)}])
    cells=lower(cells,[{n:opposite(n),b:Math.max(...d)}])
  }else{
    const convex=sides.every(({u},i)=>cross(sides.at(i-1)!.u,u)>=-eps)
    for(const [i,{a,b,u,n}] of sides.entries()){
      const fs=[plane(n,a)]
      if(!convex){
        // At an inside corner continue the neighbouring pitch into
        // the valley. Tangent caps there would create spurious ridges.
        const first=sides.at(i-1)!,last=sides[(i+1)%sides.length]
        fs.push(plane(opposite(n),a),
          plane(cross(first.u,u)<-eps?first.n:opposite(u),a),
          plane(cross(u,last.u)<-eps?last.n:u,b))
      }
      cells=lower(cells,fs)
    }
  }
  const faces=dissolve(cells)
  const covered=faces.reduce((sum,f)=>sum+polygonArea(f.ring),0)
  check(Math.abs(covered-polygonArea(ring))<.0001,'屋面没有完整覆盖口沿，请减小出檐。')
  return faces
}
