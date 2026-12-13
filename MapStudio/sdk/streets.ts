import { dist, dist2, mid, v3 } from './geometry.js'
import type { Ground, Road } from './land.js'
import type { XZ, XYZ } from './model.js'

/** One half of a cross section from the centre line to the outside edge. */
export type StreetSlice={center:XZ,edge:XZ,width:number}
export type StreetCell={a:StreetSlice,b:StreetSlice,side:number,edge:boolean}
const precision=.001 // metres, miter tolerance for the outside silhouette
const trimPrecision=.000125 // metres, interior medial-axis and radial bisections

/**
 * Partition each side of a swept polyline at its medial axis. Offsetting a
 * smoothed tangent by half the width folds the inside lane over itself at a
 * tight bend. Instead, ownership ends when another part of the centre line
 * becomes closer. The outside of a turn is the corresponding circular sector.
 * Only edges exposed at the same elevation receive a kerb and a skirt.
 */
export function streetCells(ground:Ground,road:Road,spacing:number,step:number){
  if(!Number.isFinite(spacing)||spacing<=0||!Number.isFinite(step)||step<0)throw Error('道路采样间距或步高无效。')
  if(road.route.use!=='road')throw Error('仅普通道路使用地表横断面。')
  const {curve,width}=road,radius=width/2,points=curve.points
  const closed=dist2(points[0],points.at(-1)!)<1e-12
  const result:StreetCell[]=[]
  const others=ground.decks.filter(d=>d!==road)
  const outline=new WeakMap<StreetSlice,number>()
  const original=(s:StreetSlice)=>outline.get(s)??s.width
  function slice(center:XZ,n:XZ):StreetSlice{
    const at=(r:number):XZ=>[center[0]+n[0]*r,center[1]+n[1]*r]
    let lo=0,hi=radius
    function trim(tolerance:number){
      // The offset ray leaves this segment's nearest-point cell once.
      while(hi-lo>tolerance){
        const r=(lo+hi)/2
        if(curve.nearest(at(r),true).distance>=r-1e-7)lo=r
        else hi=r
      }
      return hi
    }
    if(curve.nearest(at(hi),true).distance<hi-1e-7)trim(precision)
    if(hi===radius)return {center,edge:at(radius),width:radius}
    const coarse=hi
    // Use the enclosing bound of the final submillimetre interval. Picking
    // the inner bound on both sides leaves a crack at the medial axis.
    const width=trim(trimPrecision)
    const s={center,edge:at(width),width}
    outline.set(s,coarse)
    return s
  }
  function exposed(p:XZ){
    const y=ground.streetHeight(road,p)
    for(const other of others){
      // Test adjoining pavements before adding kerbs. Looking up an
      // adjoining kerb here would recursively generate both streets.
      const hit=ground.deckAt(other,p,false)
      if(hit&&Math.abs(hit.y-y)<=step)return false
    }
    return true
  }
  function emit(a:StreetSlice,b:StreetSlice,side:number){
    if(!a.width&&!b.width)return
    const edge=a.width===radius&&b.width===radius&&exposed(mid(a.edge,b.edge))
    result.push({a,b,side,edge})
  }
  function span(i:number,n:XZ,side:number){
    const p=points[i-1],q=points[i]
    function end(k:number):StreetSlice{
      const center=points[k],m=joins.get(k)
      if(m)return slice(center,[side*m[0],side*m[1]])
      // At a round join the inner normal enters the neighbouring segment's
      // nearest-point cell immediately. Its exact trim is zero. Taking the
      // upper bisection bound here would leave a fan of microscopic faces.
      const angle=turns.get(k)
      if(angle!==undefined&&side*angle<0&&Math.abs(angle)<Math.PI)
        return {center,edge:center,width:0}
      return slice(center,n)
    }
    let a=end(i-1)
    const last=end(i)
    // A short segment between two inside corners still owns a middle strip.
    const count=Math.max(!a.width&&!last.width?2:1,Math.ceil(dist(p,q)/spacing))
    function refine(a:StreetSlice,b:StreetSlice){
      // On a tight curve, more than one inside bend can compete for
      // space. Subdivide until the clipped edge follows that boundary.
      const length=dist(a.center,b.center)
      if((a.width<radius||b.width<radius)&&length>trimPrecision){
        const m=slice(mid(a.center,b.center),n)
        // Preserve the exterior subdivision exactly, including the point
        // at which a kerb ends. Extra stations belong only to interior cuts.
        const split=length>precision&&Math.abs(original(m)-(original(a)+original(b))/2)>precision
        const interior=a.width<radius&&b.width<radius&&m.width<radius
        if(split||interior&&Math.abs(m.width-(a.width+b.width)/2)>trimPrecision){
          refine(a,m)
          refine(m,b)
          return
        }
      }
      emit(a,b,side)
    }
    for(let j=1;j<=count;j++){
      const b=j===count?last:slice(mid(p,q,j/count),n)
      refine(a,b)
      a=b
    }
  }
  function direction(i:number):XZ{
    const a=points[i-1],b=points[i],length=dist(a,b)
    return [(b[0]-a[0])/length,(b[1]-a[1])/length]
  }
  // A nearly straight bend needs no arc fan when a miter lies within
  // the trim tolerance of the swept outline. Limit its tangential shift
  // to half a sample so adjacent sections cannot trade places.
  const joins=new Map<number,XZ>(),turns=new Map<number,number>()
  for(let i=1;i<points.length-(closed?0:1);i++){
    const j=i===points.length-1?1:i+1
    const [x,z]=direction(i),[u,v]=direction(j)
    const angle=Math.atan2(x*v-z*u,x*u+z*v)
    if(Math.abs(angle)>=1e-7){
      turns.set(i,angle)
      if(j===1)turns.set(0,angle)
    }
    const denom=1+x*u+z*v
    if(denom<=0)continue
    const normal:XZ=[(z+v)/denom,-(x+u)/denom]
    if(radius*(Math.hypot(...normal)-1)>precision)continue
    const interval=(k:number)=>{
      const length=curve.lengths[k]-curve.lengths[k-1]
      return length/Math.ceil(length/spacing)
    }
    if(radius*Math.abs(x*v-z*u)/denom>=Math.min(interval(i),interval(j))/2)continue
    joins.set(i,normal)
    if(j===1)joins.set(0,normal)
  }
  for(let i=1;i<points.length;i++){
    const p=points[i-1],q=points[i],[x,z]=direction(i)
    for(const side of [-1,1])span(i,[z*side,-x*side],side)
    if(i===points.length-1&&!closed)break
    if(joins.has(i))continue
    const angle=turns.get(i)
    if(angle===undefined)continue
    const side=Math.sign(angle),start=Math.atan2(-x*side,z*side)
    const count=Math.ceil(Math.abs(angle)*radius/spacing)
    let a=slice(q,[z*side,-x*side])
    for(let j=1;j<=count;j++){
      const azimuth=start+angle*j/count
      const b=slice(q,[Math.cos(azimuth),Math.sin(azimuth)])
      emit(a,b,side)
      a=b
    }
  }
  return result
}

/** Metres. The top is 130 mm above the asphalt centre of the coping.
 * Vary the finish, never randomise the height below the player's feet. */
export const kerbHalfWidth=.105
export const kerbDepth=.15
const kerbRise=.13
type Top=[XYZ,XYZ,XYZ,XYZ]

/** Vertical hit on the same triangle fan used by Batch.quad and GLB. */
function topAt([x,z]:XZ,a:XYZ,b:XYZ,c:XYZ){
  const bx=b[0]-a[0],bz=b[2]-a[2],cx=c[0]-a[0],cz=c[2]-a[2]
  const area=bx*cz-bz*cx
  if(Math.abs(area)<1e-12)return
  const u=((x-a[0])*cz-(z-a[2])*cx)/area
  const v=((z-a[2])*bx-(x-a[0])*bz)/area
  if(u>=-1e-8&&v>=-1e-8&&u+v<=1+1e-8)return a[1]+u*(b[1]-a[1])+v*(c[1]-a[1])
}

export function streetSections(ground:Ground,road:Road,step:number){
  const cells=streetCells(ground,road,.52,step)
  const tops=new Map<StreetCell,Top>()
  // One-metre cells bound the query cost on long routes. Neighbouring
  // segments share both corners even on the outer fan of a bend.
  const bins=new Map<number,Map<number,Top[]>>()
  function ends(s:StreetSlice){
    const [x,z]=s.edge
    const y=ground.streetHeight(road,s.edge)+kerbRise
    const dx=x-s.center[0],dz=z-s.center[1]
    const k=kerbHalfWidth/Math.hypot(dx,dz)
    return [v3([x-dx*k,z-dz*k],y),v3([x+dx*k,z+dz*k],y)]
  }
  if(road.route.border)for(const cell of cells){
    if(!cell.edge)continue
    const [a,d]=ends(cell.a),[b,c]=ends(cell.b)
    const top:Top=cell.side>0?[a,b,c,d]:[d,c,b,a]
    tops.set(cell,top)
    const xs=top.map(p=>Math.floor(p[0])),zs=top.map(p=>Math.floor(p[2]))
    for(let x=Math.min(...xs);x<=Math.max(...xs);x++){
      let row=bins.get(x)
      if(!row)bins.set(x,row=new Map())
      for(let z=Math.min(...zs);z<=Math.max(...zs);z++){
        let list=row.get(z)
        if(!list)row.set(z,list=[])
        list.push(top)
      }
    }
  }
  function height(p:XZ){
    const hits=bins.get(Math.floor(p[0]))?.get(Math.floor(p[1]))
    let best:number|undefined
    if(hits)for(const [a,b,c,d] of hits){
      const y=topAt(p,a,b,c)??topAt(p,a,c,d)
      if(y!==undefined&&(best===undefined||y>best))best=y
    }
    return best
  }
  return {cells,tops,height}
}
