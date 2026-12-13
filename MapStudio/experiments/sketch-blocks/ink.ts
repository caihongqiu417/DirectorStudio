import {add,check,dot} from '../../sdk/assembly-query.js'
import {bounds,clamp,dist,mid,patternStations,polygonArea,segmentT,simplify,type XZ} from '../../sdk/index.js'

export type Contour={points:XZ[],closed:boolean,maybe:boolean,gap:number,joins:number[],error:number}
const last=(a:XZ[])=>a[a.length-1]
const cross=(a:XZ,b:XZ)=>a[0]*b[1]-a[1]*b[0]

// Average neighbouring samples by distance, not event count. A pause at a
// corner must not outweigh the rest of the stroke. Keep the two end anchors.
function fair(line:XZ[],radius:number){
  const lengths=[0]
  for(let i=1;i<line.length;i++)lengths.push(lengths[i-1]+dist(line[i-1],line[i]))
  const at=(s:number,i:number)=>{
    if(s<=0)return line[0]
    if(s>=lastLength)return last(line)
    while(i>0&&lengths[i]>s)i--
    while(lengths[i+1]<s)i++
    return mid(line[i],line[i+1],(s-lengths[i])/(lengths[i+1]-lengths[i]))
  }
  const lastLength=lengths.at(-1)!
  return line.map((p,i)=>{
    const s=lengths[i],d=Math.min(radius,s,lastLength-s)
    return d?mid(p,mid(at(s-d,i),at(s+d,i)),.5):p
  })
}

// At a broken corner, intersect the two support lines if both land near
// the gap. Truncate a short overshoot. Nearly parallel ends use a midpoint.
function seam(a:XZ[],b:XZ[],error:number){
  const x=last(a),y=b[0],gap=dist(x,y)
  const before=simplify(a,error).at(-2)!,after=simplify(b,error)[1]
  const u=add(x,before,-1),v=add(after,y,-1),den=cross(u,v)
  if(Math.abs(den)>.24*dist(before,x)*dist(y,after)){
    const meet=add(x,u,cross(add(y,x,-1),v)/den)
    const r=gap*1.4+error
    if(dist(meet,x)<r&&dist(meet,y)<r)return meet
  }
  return mid(x,y)
}

function splice(a:XZ[],b:XZ[],error:number){
  const m=seam(a,b,error)
  const trim=(line:XZ[])=>{
    const direction=add(last(line),m,-1)
    line.pop()
    while(line.length>1&&dist(last(line),m)<=dist([0,0],direction)+error
      &&dot(add(last(line),m,-1),direction)>=0)line.pop()
  }
  trim(a);b.reverse();trim(b)
  return [...a,m,...b.reverse()]
}

// Robust jitter estimate from local cross-track offsets. Ignore short
// polylines: a few deliberate corners don't constitute evidence of noise.
function noise(lines:XZ[][]){
  const residuals:number[]=[]
  for(const line of lines)for(let i=2;i<line.length-2;i++){
    const a=line[i-2],b=line[i+2],p=line[i]
    if(dist(a,b)<.001)continue
    residuals.push(Math.abs(cross(add(p,a,-1),add(b,a,-1)))/dist(a,b))
  }
  return residuals.length<18?0:residuals.sort((a,b)=>a-b)[Math.floor(residuals.length/2)]
}

// RDP may retain a redundant point where the contour was split or two
// pen strokes met. Only collapse if the point projects between neighbours.
function prune(points:XZ[],closed:boolean,error:number){
  const p=points.slice()
  while(p.length>(closed?3:2)){
    let best=error,k=-1
    for(let i=closed?0:1;i<p.length-(closed?0:1);i++){
      const a=p.at(i-1)!,b=p[(i+1)%p.length],t=segmentT(p[i],a,b)
      if(t<=0||t>=1)continue
      const d=dist(p[i],mid(a,b,t))
      if(d<best){best=d;k=i}
    }
    if(k<0)break
    p.splice(k,1)
  }
  return p
}

// A point selected by RDP may itself be a noise extreme. Fit the interior
// of each long run by orthogonal regression, then intersect adjacent lines.
// Keep endpoints, unsupported sides and unstable intersections unchanged.
function refine(points:XZ[],samples:XZ[],closed:boolean,error:number){
  const count=points.length
  const edges=points.slice(0,closed?count:count-1).map((a,i)=>({a,b:points[(i+1)%count],inliers:[] as XZ[]}))
  for(const p of samples){
    let best=error*1.5,edge
    for(const e of edges){
      const t=segmentT(p,e.a,e.b)
      if(t<.1||t>.9)continue
      const d=dist(p,mid(e.a,e.b,t))
      if(d<best){best=d;edge=e}
    }
    edge?.inliers.push(p)
  }
  const lines=edges.map(({a,b,inliers})=>{
    const fallback={p:a,u:add(b,a,-1)}
    const n=inliers.length
    if(n<6||dist(a,b)<error*5)return fallback
    const p=inliers.reduce((sum,q)=>add(sum,q,1/n),[0,0] as XZ)
    let xx=0,xz=0,zz=0
    for(const q of inliers){
      const [x,z]=add(q,p,-1)
      xx+=x*x;xz+=x*z;zz+=z*z
    }
    const angle=Math.atan2(2*xz,xx-zz)/2
    const u:XZ=[Math.cos(angle),Math.sin(angle)]
    if(Math.abs(cross(add(a,p,-1),u))>error||Math.abs(cross(add(b,p,-1),u))>error)return fallback
    return {p,u}
  })
  const result=points.map((v,i)=>{
    if(!closed&&(i===0||i===count-1))return v
    const a=lines.at(i-1)!,b=lines[i],den=cross(a.u,b.u)
    if(Math.abs(den)<.27*Math.hypot(...a.u)*Math.hypot(...b.u))return v
    const meet=add(a.p,a.u,cross(add(b.p,a.p,-1),b.u)/den)
    return dist(v,meet)<1.8*error?meet:v
  })
  return prune(result,closed,error)
}

/** World space X/Z strokes in metres. pixelM is the local ground length
 * of a CSS pixel (median of sampled positions). Bound it by object scale. */
export function fit(strokes:XZ[][],pixelM=.02):Contour{
  check(strokes.length>0&&strokes.length<=32&&strokes.flat().length<=8192,'一次最多画 32 笔、8192 个点。')
  check(Number.isFinite(pixelM)&&pixelM>0,'请检查画布比例。')
  const chains=strokes.map(raw=>{
    const pts:XZ[]=[]
    for(const p of raw){
      check(p.length===2&&p.every(Number.isFinite),'有笔迹落在地平线外，请换个角度。')
      if(!pts.length||dist(last(pts),p)>.001)pts.push(p)
    }
    check(pts.length>=2,'请拖动画一段，或切换到点选。')
    return pts
  })
  const box=bounds(chains.flat()),size=Math.hypot(box.width,box.depth)
  check(size>=.45,'轮廓太小，请放大后再画。')
  // 3.5 screen pixels for hand tremor, at most 2.6% of the diagonal.
  // Never bridge more than 1.2 m without an explicit alternative.
  const base=clamp(3.5*pixelM,size*.009,size*.026)
  const error=Math.max(base,Math.min(size*.026,10*pixelM,noise(chains)*3.8))
  const join=Math.min(1.2,Math.max(3*base,size*.062)),joins:number[]=[]
  while(chains.length>1){
    let best=Infinity,pair=[0,0,0,0]
    for(const [i,a] of chains.entries())for(let j=i+1;j<chains.length;j++){
      const b=chains[j]
      for(const left of [0,1])for(const right of [0,1]){
        const d=dist(left?a[0]:last(a),right?last(b):b[0])
        if(d<best){best=d;pair=[i,j,left,right]}
      }
    }
    check(best<=join,'两笔相隔 '+best.toFixed(2)+' 米，请补一笔连接，或退掉末笔。')
    const [i,j,left,right]=pair
    const a=chains[i],b=chains.splice(j,1)[0]
    chains[i]=splice(left?a.reverse():a,right?b.reverse():b,error)
    joins.push(best)
  }
  let raw=chains[0]
  const gap=dist(raw[0],last(raw))
  const closed=gap<=join&&raw.length>3
  if(closed){
    const split=raw.reduce((k,p,i)=>dist(raw[0],p)>dist(raw[0],raw[k])?i:k,0)
    check(split>0&&split<raw.length-1,'无法辨认起点，请把轮廓画大些。')
    raw=splice(raw.slice(split),raw.slice(0,split+1),error)
  }
  // A closed RDP run otherwise keeps an arbitrary mid-edge starting point.
  let points=simplify(fair(raw,error*.68),error)
  if(closed)points.pop()
  check(points.length<=512,'笔迹太密，请分段画。')
  points=prune(points,closed,error)
  check(points.length<=128,'转折太多，请分段画。')
  points=refine(points,raw,closed,error)
  if(closed){
    check(points.length>=3&&polygonArea(points)>.2,'没有围出足够面积，请拉开两边。')
    patternStations(points,true,3,'inward') // SDK loop simplicity / backtracking guard
  }
  const maybe=!closed&&points.length>=3&&gap<=Math.min(3,size*.22)&&polygonArea(points)>size*size*.04
  return {points,closed,maybe,gap,joins,error}
}
