import {check} from '../../sdk/assembly-query.js'
import {dist,edgeDistance,mid,polygonArea,type XZ} from '../../sdk/index.js'
import {cross,dissolve,signed,sub} from './pitches.js'

const eps=1e-8
const side=(a:XZ,b:XZ,q:XZ)=>cross(sub(b,a),sub(q,a))
const next=(p:XZ[],i:number)=>p[(i+1)%p.length]
function clean(p:XZ[]){
  const q=p.slice()
  for(let i=q.length-1;i>=0&&q.length>=3;i--)
    if(edgeDistance(q[i],[q.at(i-1)!,next(q,i)])<eps)q.splice(i,1)
  return q.length<3||polygonArea(q)<1e-10?[]:q
}
// Keep convex panels intact. Concave panels are partitioned before subtraction,
// so one cut can produce several non-touching pieces or a hole.
export function partition(ring:XZ[]):XZ[][]{
  const p=clean(ring)
  check(p.length,'上层的轮廓太窄，请拉开两边。')
  if(signed(p)<0)p.reverse()
  const parts:XZ[][]=[]
  while(p.some((b,i)=>side(p.at(i-1)!,b,next(p,i))< -eps)){
    const i=p.findIndex((b,i)=>{
      const a=p.at(i-1)!,c=next(p,i)
      return side(a,b,c)>eps&&!p.some(v=>v!==a&&v!==b&&v!==c&&
        side(a,b,v)>=-eps&&side(b,c,v)>=-eps&&side(c,a,v)>=-eps)
    })
    check(i>=0,'加层轮廓重叠，请移开转角。')
    parts.push([p.at(i-1)!,p[i],next(p,i)])
    p.splice(i,1)
  }
  parts.push(p)
  return parts
}

function split(ring:XZ[],a:XZ,b:XZ){
  const inside:XZ[]=[],outside:XZ[]=[]
  const sign=ring.map(q=>side(a,b,q)/dist(a,b))
  for(const [i,p] of ring.entries()){
    const x=sign[i],y=sign[(i+1)%ring.length]
    if(x>=-eps)inside.push(p)
    if(x<=eps)outside.push(p)
    if(x>eps&&y< -eps||x< -eps&&y>eps){
      const m=mid(p,next(ring,i),x/(x-y))
      inside.push(m);outside.push(m)
    }
  }
  return [clean(inside),clean(outside)]
}
// After each clip, only the inside can intersect a subsequent half-plane.
// All outside fragments are disjoint and can be emitted directly.
export function difference(subject:XZ[],cut:XZ[]){
  let overlap=subject
  const rest:XZ[][]=[]
  for(const [i,a] of cut.entries()){
    const [keep,outer]=split(overlap,a,next(cut,i))
    if(!keep.length)return {overlap:[],rest:[subject]}
    if(outer.length)rest.push(outer)
    overlap=keep
  }
  return {overlap,rest}
}

// A grazing cut may split off a sliver solely because we decomposed the
// input. Rejoin across a shared segment on this plane, never across a hole.
export function coalesce(parts:XZ[][],threshold:number){
  const plane={n:[0,0] as XZ,b:0}
  for(let i=parts.length-1;i>=0;i--){
    const a=parts[i]
    if(polygonArea(a)>=threshold)continue
    for(const [j,b] of parts.entries()){
      if(i===j||!a.some(v=>edgeDistance(v,b)<eps*3))continue
      const joined=dissolve([{ring:a,plane},{ring:b,plane}])
      if(joined.length!==1)continue
      const points=joined[0].ring
      if(points.some((p,k)=>points.slice(k+1).some(q=>dist(p,q)<eps)))continue
      if(Math.abs(polygonArea(points)-polygonArea(a)-polygonArea(b))>1e-8)continue
      parts[j]=points
      parts.splice(i,1)
      break
    }
  }
}
