import type {XZ} from './model.js'
import {bounds,dist2,mid,segmentT} from './geometry.js'

export type Boundary={points:XZ[],radius:number,closed:boolean,box:ReturnType<typeof bounds>}
export function boundary(points:XZ[],radius=0,closed=true):Boundary{
  return {points,radius,closed,box:bounds(points)}
}
const geometryBudget=6_000_000
const distance2=(p:XZ,a:XZ,b:XZ)=>dist2(p,mid(a,b,segmentT(p,a,b)))
export function side(a:XZ,b:XZ,p:XZ){
  return (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
}

/** Exact separation and intersection prevent narrow channels and protection
 * strips between sampled sections from disappearing. End caps are rounded.
 * For a closed boundary, the caller also tests containment of the first point. */
export function touches(a:XZ,b:XZ,obstacle:Boundary,radius:number,work:{edges:number,error?:string}){
  const {box,points,closed}=obstacle,r=radius+obstacle.radius
  const x=Math.min(a[0],b[0])-r,X=Math.max(a[0],b[0])+r
  const z=Math.min(a[1],b[1])-r,Z=Math.max(a[1],b[1])+r
  if(x>box.right||X<box.left||z>box.bottom||Z<box.top)return false
  work.edges+=points.length
  if(work.edges>geometryBudget)throw Error(work.error??'河岸轮廓或道路过于复杂，选线检查量超限。请分段重画，跨水段改用桥梁。')
  for(let i=closed?0:1;i<points.length;i++){
    const u=points[i?i-1:points.length-1],v=points[i]
    if(x>Math.max(u[0],v[0])||X<Math.min(u[0],v[0])||z>Math.max(u[1],v[1])||Z<Math.min(u[1],v[1]))continue
    if(side(a,b,u)*side(a,b,v)<0&&side(u,v,a)*side(u,v,b)<0)return true
    if(Math.min(distance2(u,a,b),distance2(v,a,b),distance2(a,u,v),distance2(b,u,v))<=r*r)return true
  }
  return false
}
