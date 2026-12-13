import {check} from '../../sdk/assembly-query.js'
import {bounds,dist,edgeDistance,inside,polygonArea,type XZ} from '../../sdk/index.js'
import {curveFaces,type CurveRoof} from './curve.js'
import {coalesce,difference,partition} from './mass-clip.js'
import {signed,type Face} from './pitches.js'

function limits(ring:XZ[]){
  const b=bounds(ring)
  return {l:b.left,t:b.top,r:b.left+b.width,b:b.top+b.depth}
}
const contains=(q:XZ,ring:XZ[])=>inside(q,ring)||edgeDistance(q,ring)<1e-7

/** Trim the projection of the original graded panels, keeping the same
 * affine height on each survivor. Each cutter is convex, so an inner ring
 * can split a panel into separate visible fragments without bridging it. */
export function curveCourt(rings:XZ[][],spec:CurveRoof){
  const mesh=curveFaces(rings[0],spec)
  const cutters=rings.slice(1).flatMap(r=>partition(r)).map(poly=>({poly,...limits(poly)}))
  const cells:Face[]=[]
  const net=rings.reduce((sum,r)=>sum+signed(r),0)
  for(const panel of mesh.panels){
    const {ring,h,slope}=panel,box=limits(ring)
    let parts:XZ[][]|undefined
    for(const cut of cutters){
      if(cut.l>=box.r||cut.t>=box.b||cut.r<=box.l||cut.b<=box.t)continue
      parts??=partition(ring)
      parts=parts.flatMap(p=>difference(p,cut.poly).rest)
      if(!parts.length)break
    }
    if(!parts||Math.abs(parts.reduce((sum,p)=>sum+polygonArea(p),0)-polygonArea(ring))<1e-9)
      parts=[ring]
    else coalesce(parts,.00011)
    for(const p of parts)if(polygonArea(p)>3e-9)
      cells.push({ring:p,plane:{n:slope,b:h([0,0])}})
  }
  check(Math.abs(cells.reduce((sum,p)=>sum+polygonArea(p.ring),0)-net)<.00001,
    '曲面切口没有闭合，请调整院角或出檐。')
  const height=(p:XZ)=>{
    const panel=mesh.panels.find(f=>contains(p,f.ring))
    check(panel,'院墙越过了曲面外檐，请向内移动。')
    return panel.h(p)
  }
  // A court may remove the summit itself. Mark only an intact peak,
  // on exactly one surviving panel actually incident to that peak.
  const peakIds=new Map<number,number>()
  if(spec.kind==='spire'){
    for(const peak of mesh.peaks){
      if(rings.slice(1).some(hole=>contains(peak.p,hole)))continue
      const i=cells.findIndex(c=>c.ring.some(p=>dist(p,peak.p)<1e-6))
      if(i>=0)peakIds.set(i,peakIds.size)
    }
  }
  return {cells,height,peakIds}
}
