import type {Mask} from './land.js'
import {bounds,dist,type Curve} from './geometry.js'
import type {XZ} from './model.js'

// The formed bank retains some weight until this far past the edge. A
// shoreline inside it would abruptly cut off the earthwork at water level.
export const bankBlend=1 // horizontal metres

/** Probe the same round-ended strip as Curve.nearest. A rectangular
 * pavement test misses both the cap behind a pin and the outside of bends.
 * Explicit masks/channels are checked analytically in checkCorridor. */
export function checkShore(curve:Curve,radius:number,water:number,source:(p:XZ)=>number,name:string,masks:readonly Mask[]){
  const reach=radius+bankBlend
  let probes=0
  const dry=(x:number,z:number)=>{
    if(++probes>1_500_000)throw Error('「'+name+'」的岸边过长，请分段检查。')
    if(source([x,z])<water-1e-6)
      throw Error('「'+name+'」的路边或端头离水太近，整平会留下陡坎。请先收窄道路或把路移向岸内。')
  }
  // A small or thin authored depression can lie entirely between fixed
  // samples. Also probe its own geometry, retaining all subsequent brush
  // strokes and foundation overrides when evaluating the final water line.
  for(const {points,patch,node} of masks){
    if(!(patch.mode==='raise'&&patch.amount<0||patch.mode==='level'&&patch.amount+node.position[1]<water))continue
    const box=bounds(points)
    if(curve.nearest(box.center).distance>reach+Math.hypot(box.width,box.depth)/2)continue
    const probe=(p:XZ)=>{if(curve.nearest(p).distance<reach-1e-7)dry(p[0],p[1])}
    probe(box.center)
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length],length=dist(a,b)
      if(length<1e-9)continue
      const dx=(b[1]-a[1])/length,dz=(a[0]-b[0])/length
      const n=Math.ceil(length/.25)
      for(let k=0;k<n;k++){
        if(++probes>1_500_000)throw Error('「'+name+'」附近的低洼轮廓过长，请分段检查。')
        const t=(k+.5)/n,x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t
        if(curve.nearest([x,z]).distance>reach+.25)continue
        // Both windings are accepted. Retain a near-boundary sample even
        // for a thin hard-edged stroke and another inside a feathered one.
        const offset=patch.fade?Math.min(.125,patch.fade):1e-5
        for(const sign of [-1,1])probe([x+dx*sign*offset,z+dz*sign*offset])
      }
    }
  }
  const arc=(p:XZ,a:number,sweep:number,cap=false)=>{
    // End caps include the interior where there were no transverse samples.
    const steps=Math.max(1,Math.ceil(Math.abs(sweep)*reach/.25))
    for(let i=0;i<=steps;i++){
      const t=a+sweep*i/steps,x=Math.cos(t),z=Math.sin(t)
      for(let d=reach;d>(cap?0:radius);d-=.25)dry(p[0]+x*d,p[1]+z*d)
    }
  }
  const pts=curve.points
  let last:number|undefined
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i],length=dist(a,b)
    if(length<1e-9)continue
    const normal=Math.atan2(a[0]-b[0],b[1]-a[1])
    if(last===undefined)arc(a,normal,-Math.PI,true)
    else{
      const turn=Math.atan2(Math.sin(normal-last),Math.cos(normal-last))
      if(Math.abs(turn)*reach>1e-5)arc(a,last+(turn<0?Math.PI:0),turn)
    }
    const count=Math.ceil(length/.25),nx=Math.cos(normal),nz=Math.sin(normal)
    for(let j=0;j<=count;j++){
      const x=a[0]+(b[0]-a[0])*j/count,z=a[1]+(b[1]-a[1])*j/count
      for(let d=reach;d>radius;d-=.25){
        dry(x+nx*d,z+nz*d)
        dry(x-nx*d,z-nz*d)
      }
    }
    last=normal
  }
  if(last!==undefined)arc(pts.at(-1)!,last,Math.PI,true)
}
