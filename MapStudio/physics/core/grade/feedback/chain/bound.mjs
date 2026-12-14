import {add,sub,mul,unit,dist,dot,clamp,rotate} from '../../../../actors/math.mjs'

// The possible shin vectors lie on a spherical cap about the original
// ankle-to-hip axis. Translate the ankle back to its original location
// and enlarge the hip budget by the same amount. This superset contains
// every fixed-length solution under both joint budgets.
export function intrusionBound(leg,box,{hipMM=0,ankleMM=0}={}){
  if(![hipMM,ankleMM].every(x=>Number.isFinite(x)&&x>=0))throw Error('关节位移上限无效')
  const {hip,knee,ankle}=leg
  const d=dist(ankle,hip),L=dist(ankle,knee),u=dist(knee,hip)+(hipMM+ankleMM)/1000
  if(Math.min(d,L)<1e-8)throw Error('无法验证退化腿骨')
  const axis=unit(sub(hip,ankle))
  const cos=clamp((d*d+L*L-u*u)/(2*d*L),-1,1)
  const faces=[]
  for(let i=0;i<3;i++)for(const sign of [-1,1]){
    const n=unit(rotate(box.rotation,[0,1,2].map(j=>j===i?sign:0)))
    const s=clamp(dot(n,axis),-1,1)
    const support=s>=cos?1:s*cos+Math.sqrt(Math.max(0,(1-s*s)*(1-cos*cos)))
    const clearance=box.size[i]/2-dot(n,sub(ankle,box.position))-ankleMM/1000
    faces.push({clearance,slope:-support*L})
  }
  // The least distance to all six faces is a concave piecewise linear
  // function of the fraction from ankle to knee. Check all intersections.
  const points=[0,1]
  for(const a of faces)for(const b of faces){
    const t=(b.clearance-a.clearance)/(a.slope-b.slope)
    if(t>0&&t<1)points.push(t)
  }
  let depthMM=0,fraction=null
  for(const t of points){
    const depth=1000*Math.min(...faces.map(f=>f.clearance+t*f.slope))
    if(depth>depthMM){depthMM=depth;fraction=t}
  }
  return {depthMM,fraction}
}

export function barriers(raw,options){
  let max={depthMM:0}
  const blocked=[]
  for(const f of raw.frames)for(const [side,leg] of Object.entries(f.legs)){
    if(!leg.touch&&!(leg.impulse>0))continue
    const hit=intrusionBound(leg,f.box,options)
    if(hit.depthMM>1e-6){
      const item={...hit,tick:f.tick,side}
      blocked.push(item)
      if(hit.depthMM>max.depthMM)max=item
    }
  }
  return {...options,max,blocked}
}
