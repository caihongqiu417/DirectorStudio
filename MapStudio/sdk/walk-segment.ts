import type {Obstacle} from './compiler.js'
import {clamp,deg,dist,horizontal,lerp,mid,rotate,segmentT,v3} from './geometry.js'
import type {Ground} from './land.js'
import type {XYZ} from './model.js'

/** Minimum horizontal clearance along a linear foot displacement, only while
 * the open vertical intervals overlap. Same circular and expanded local-box
 * convention as overlaps(). Everything except t is measured in metres. */
export function obstacleSweep(o:Obstacle,a:XYZ,b:XYZ,height:number,limit:number){
  if(o.high<=Math.min(a[1],b[1])||o.low>=Math.max(a[1],b[1])+height)return
  const [hx,hz]=o.half,[x,z]=o.center
  const bound=o.round?hx+limit:hx+hz+2*limit
  if(Math.min(a[0],b[0])>x+bound||Math.max(a[0],b[0])<x-bound||
     Math.min(a[2],b[2])>z+bound||Math.max(a[2],b[2])<z-bound)return
  let lo=0,hi=1
  const dy=b[1]-a[1]
  if(dy){
    const c=(o.low-height-a[1])/dy,d=(o.high-a[1])/dy
    lo=Math.max(0,Math.min(c,d));hi=Math.min(1,Math.max(c,d))
    if(lo>=hi)return
  }
  if(o.round){
    const t=clamp(segmentT(o.center,horizontal(a),horizontal(b)),lo,hi)
    const gap=Math.hypot(lerp(a[0],b[0],t)-x,lerp(a[2],b[2],t)-z)-hx
    if(gap<limit)return {gap,t}
    return
  }
  const [u,v]=rotate([a[0]-x,a[2]-z],-o.yaw)
  const [du,dv]=rotate([b[0]-a[0],b[2]-a[2]],-o.yaw)
  if(Math.max(u,u+du)<=-hx-limit||Math.min(u,u+du)>=hx+limit||
     Math.max(v,v+dv)<=-hz-limit||Math.min(v,v+dv)>=hz+limit)return
  // max(|x|-hx, |z|-hz) is a convex upper envelope of four lines.
  // Its minimum is at an end or a pairwise intersection of those lines.
  let gap=limit,t=lo
  function probe(s:number){
    if(!(s>=lo&&s<=hi))return
    const d=Math.max(Math.abs(u+s*du)-hx,Math.abs(v+s*dv)-hz)
    if(d<gap){gap=d;t=s}
  }
  probe(lo);probe(hi)
  if(du)probe(-u/du)
  if(dv)probe(-v/dv)
  if(du!==dv){
    probe((hx-hz-u+v)/(du-dv));probe((hz-hx-u+v)/(du-dv))
  }
  if(du!==-dv){
    probe((hx-hz-u-v)/(du+dv));probe((hz-hx-u-v)/(du+dv))
  }
  if(gap<limit)return {gap,t}
}

/** A private trace supplied by callers who need to tell a continuous ramp
 * from a support switch. Object identity lasts one compile only. */
export type FootContact={owner?:object,level?:number}

/** Bound the directional grade on each continuous support. Only an actual
 * change of supporting surface can consume vertical rise as a step. The
 * metre-scale tolerance is the navigation kernel's existing distance epsilon.
 * Preserve the original step and drop constraints on both sides of a switch. */
export function supportProfile(ground:Ground,a:XYZ,b:XYZ,from:FootContact,to:FootContact,
                               step:number,epsilon:number,spend:()=>void){
  let slope=0,up=0,down=0
  function section(p:XYZ,q:XYZ,left:FootContact,right:FootContact){
    const run=dist(horizontal(p),horizontal(q)),rise=q[1]-p[1]
    if(left.owner===right.owner&&left.level===right.level){
      if(run>epsilon)slope=Math.max(slope,Math.atan2(Math.abs(rise),run)/deg)
      return
    }
    if(run<=epsilon){
      up=Math.max(up,rise);down=Math.max(down,-rise)
      return
    }
    spend()
    const probe:FootContact={},at=mid(horizontal(p),horizontal(q))
    const sample=ground.walkSpace(at,p[1],step,probe)
    const m=v3(at,sample.floor)
    section(p,m,left,probe);section(m,q,probe,right)
  }
  section(a,b,from,to)
  return {slope,up,down}
}
