import { NavigationGraph, deg, epsilon, type XYZ, type XZ } from '../index.js'

/** Approach direction is measured in XZ. Inside the specified disc every
 * segment must stay in the rear cone. Checking the final edge alone would
 * admit walking through the target and turning back one grid cell later. */
export function rearRoute(graph:NavigationGraph, from:string, to:string,
  start:XYZ, end:XYZ, radius:number, halfAngle:number, facing?:XZ){
  const [fx,fz]=facing??[start[0]-end[0],start[2]-end[2]]
  const norm=Math.hypot(fx,fz)
  if(norm<=epsilon)throw Error('请指定目标朝向，或分开两点。')
  if(Math.hypot(start[0]-end[0],start[2]-end[2])<radius-epsilon)return null
  const k=Math.cos(halfAngle*deg)*norm
  const rear=(x:number,z:number)=>-(fx*x+fz*z)+epsilon*norm>=k*Math.hypot(x,z)
  function legal(p:XYZ,q:XYZ){
    const x=p[0]-end[0],z=p[2]-end[2],dx=q[0]-p[0],dz=q[2]-p[2]
    const a=dx*dx+dz*dz,b=x*dx+z*dz,c=x*x+z*z-radius*radius
    if(a===0)return c>=0||rear(x,z)
    const d=b*b-a*c
    if(d<=0)return true
    const lo=Math.max(0,(-b-Math.sqrt(d))/a),hi=Math.min(1,(-b+Math.sqrt(d))/a)
    // A sector with half angle <= 90 degrees is convex.
    return hi<=lo||rear(x+dx*lo,z+dz*lo)&&rear(x+dx*hi,z+dz*hi)
  }
  const allowed=graph.edges.flatMap(edges=>edges.filter(edge=>
    edge.points.every((p,i,points)=>!i||legal(points[i-1],p))))
  return new NavigationGraph(graph.vertices,graph.markers,[],allowed,0).route(from,to)
}
