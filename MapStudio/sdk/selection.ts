import type { Board, XYZ, XZ } from './model.js'
import type { Compiled, PlacedNode } from './compiler.js'
import { bounds, dist, edgeDistance, horizontal, inside, polygonArea, worldXZ } from './geometry.js'

/** A screen-space trace selects visible IDs, never a column through the map.
 * Samples are measured in world metres, including height on vertical faces. */
export type SurfaceSelection={ids:string[],samples:XYZ[]}
export type Stroke={tool:'line'|'loop'|'brush',points:XZ[],radius:number,surface?:SurfaceSelection}
export type Selection={ids:string[],stroke?:Stroke,hit?:XZ}

/** Set the ruler length in metres. Keep the centre of the drawing fixed
 * and preserve a rotation the author may already have set using coordinates. */
export function scalePlan(board:Pick<Board,'width'|'height'|'pins'>,metres:number):Board['pins']{
  const [a,b]=board.pins
  if(!a||!b)throw Error('先在图上选两个位置。')
  if(!Number.isFinite(metres)||metres<.001)throw Error('两处之间的距离需要大于零。')
  const center=planPoint(board,[.5,.5],1)
  const k=metres/dist(a.at,b.at)
  return board.pins.map(({at,uv})=>({uv,at:[center[0]+(at[0]-center[0])*k,center[1]+(at[1]-center[1])*k]}))
}

/** Plans have a uniform scale, not two independent axes. Preserve the image
 * aspect ratio and use X/Z coordinates of two user-picked landmarks if given. */
export function planPoint(board:Pick<Board,'width'|'height'|'pins'>, uv:XZ, span:number):XZ {
  const ratio=board.height/board.width
  const [a,b]=board.pins
  if(!b) {
    const pin=a??{uv:[.5,.5],at:[0,0]}
    const scale=span/Math.max(1,ratio)
    return [pin.at[0]+(uv[0]-pin.uv[0])*scale,pin.at[1]+(uv[1]-pin.uv[1])*ratio*scale]
  }
  const ux=b.uv[0]-a.uv[0],uz=(b.uv[1]-a.uv[1])*ratio
  const dx=b.at[0]-a.at[0],dz=b.at[1]-a.at[1]
  const denom=ux*ux+uz*uz
  if(denom<1e-8||Math.hypot(dx,dz)<.001)throw Error('两个标定点太近，请重新标定。')
  const c=(dx*ux+dz*uz)/denom,s=(dz*ux-dx*uz)/denom
  const x=uv[0]-a.uv[0],z=(uv[1]-a.uv[1])*ratio
  return [a.at[0]+c*x-s*z,a.at[1]+s*x+c*z]
}
export function contains(s:Stroke,p:XZ):boolean {
  if(s.tool==='loop')return inside(p,s.points)
  if(s.points.length===1)return dist(s.points[0],p)<s.radius
  return edgeDistance(p,s.points,false)<s.radius
}
export function matchStroke(site:Compiled,s:Stroke):PlacedNode[] {
  if(s.surface){
    const ids=new Set(s.surface.ids)
    return site.objects.filter(n=>ids.has(n.id))
  }
  const hit=(point:XZ)=>contains(s,point)
  return site.objects.filter(n=>{
    const b=n.body
    if(b.kind==='path') return site.ground.roads.get(n.id)!.curve.points.some(hit)
    if(b.kind==='patch') return b.area.some(p=>hit(worldXZ(n,p)))
    return hit(horizontal(n.position))
  })
}

/** Outline of a strip drawn with a round brush. Closed areas retain the original
 * polygon, including concavities. A click becomes a disc of the specified radius. */
export function outline(s:Stroke):XZ[]{
  if(s.surface)throw Error('物件笔迹只选取可见对象。绘制地形、路径或散布请切到地表。')
  if(s.tool==='loop' && s.points.length>=3&&polygonArea(s.points)>.001)return s.points
  if(s.tool==='loop')throw Error('请画出有面积的闭环。')
  const pts=s.points,r=s.radius
  if(!pts.length)throw Error('请先画一笔。')
  const sides:XZ[][]=[[],[]]
  const around=(p:XZ,a:number):XZ=>[p[0]+Math.cos(a)*r,p[1]+Math.sin(a)*r]
  if(pts.length===1)return Array.from({length:24},(_,k)=>around(pts[0],k*Math.PI/12))
  const cap=(at:number,a:number)=>Array.from({length:7},(_,k)=>around(pts[at],a+k*Math.PI/6))
  for(let i=0;i<pts.length;i++){
    const p=pts[i],a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)]
    const dir=Math.atan2(b[1]-a[1],b[0]-a[0])
    if(i===0) sides[0].push(...cap(i,dir+Math.PI/2))
    else if(i===pts.length-1)sides[0].push(...cap(i,dir-Math.PI/2))
    else {sides[0].push(around(p,dir-Math.PI/2));sides[1].push(around(p,dir+Math.PI/2))}
  }
  return sides[0].concat(sides[1].reverse())
}
