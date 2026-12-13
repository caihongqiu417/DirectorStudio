import type { Node, Route, XZ, XYZ } from './model.js'

export const deg = Math.PI / 180
export const clamp = (n:number, lo = 0, hi = 1) => Math.max(lo,Math.min(hi,n))
export const lerp = (a:number,b:number,t:number) => a+(b-a)*t
export function ease(lo:number,hi:number,n:number) {
  const f = clamp((n-lo)/(hi-lo))
  return f*f*(3-2*f)
}
export function hash(text:string) {
  let h = 2166136261
  for (let k=0;k<text.length;k++) h = Math.imul(h ^ text.charCodeAt(k),16777619)
  return h >>> 0
}
/** Independent streams keep unrelated edits from reshuffling planted objects. */
export function rng(seed:string|number) {
  let a = typeof seed === 'string' ? hash(seed) : seed
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const dist2 = (a:XZ,b:XZ) => (a[0]-b[0])**2+(a[1]-b[1])**2
export const dist = (a:XZ,b:XZ) => Math.sqrt(dist2(a,b))
export const mid = (a:XZ,b:XZ,t = .5): XZ => [lerp(a[0],b[0],t),lerp(a[1],b[1],t)]
export const horizontal = (p:XYZ):XZ => [p[0],p[2]]
export const v3 = (p:XZ,y=0):XYZ => [p[0],y,p[1]]
export function rotate([x,z]:XZ,yaw:number):XZ {
  const c=Math.cos(yaw*deg), s=Math.sin(yaw*deg)
  return [c*x+s*z,-s*x+c*z]
}
export function worldXZ(node: Pick<Node,'position'|'scale'|'rotation'>, [x,z]:XZ):XZ {
  const [dx,dz]=rotate([x*node.scale[0],z*node.scale[2]],node.rotation[1])
  return [node.position[0]+dx,node.position[2]+dz]
}
export function localXZ(node: Pick<Node,'position'|'scale'|'rotation'>, p:XZ):XZ {
  const [x,z]=rotate([p[0]-node.position[0],p[1]-node.position[2]],-node.rotation[1])
  return [x/node.scale[0],z/node.scale[2]]
}
export function bounds(points:XZ[]) {
  let left=Infinity, right=-Infinity, top=Infinity, bottom=-Infinity
  for(const [x,y] of points) {
    left=Math.min(x,left); right=Math.max(x,right); top=Math.min(y,top); bottom=Math.max(y,bottom)
  }
  return {left,right,top,bottom,width:right-left,depth:bottom-top,center: [(left+right)/2,(top+bottom)/2] as XZ}
}
export function inside([x,z]:XZ, loop:XZ[]):boolean {
  let hit=false
  for (let i=0,j=loop.length-1;i<loop.length;j=i++) {
    const [x1,z1]=loop[i], [x2,z2]=loop[j]
    if ((z1>z)!==(z2>z) && x < (x2-x1)*(z-z1)/(z2-z1)+x1) hit=!hit
  }
  return hit
}
export function segmentT(p:XZ,a:XZ,b:XZ) {
  const l=dist2(a,b)
  return l ? clamp(((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1]))/l) : 0
}
export function edgeDistance(p:XZ,pts:XZ[],closed=true) {
  let min=Infinity
  for(let i=closed?0:1;i<pts.length;i++){
    const a=pts[i===0?pts.length-1:i-1],b=pts[i],t=segmentT(p,a,b)
    const dx=p[0]-lerp(a[0],b[0],t),dz=p[1]-lerp(a[1],b[1],t)
    min=Math.min(min,dx*dx+dz*dz)
  }
  return Math.sqrt(min)
}
export function polygonArea(pts:XZ[]) {
  let twice=0
  for(let i=0,j=pts.length-1;i<pts.length;j=i++)
    twice+=pts[j][0]*pts[i][1]-pts[j][1]*pts[i][0]
  return Math.abs(twice)/2
}
export function circle(center:XZ,r:number,steps=24):XZ[] {
  return Array.from({length:steps},(_,k)=>[center[0]+r*Math.cos(2*Math.PI*k/steps),center[1]+r*Math.sin(2*Math.PI*k/steps)])
}
export function rect([x,z]:XZ,w:number,d=w):XZ[]{
  return [[x-w/2,z-d/2],[x+w/2,z-d/2],[x+w/2,z+d/2],[x-w/2,z+d/2]]
}
/** Ramer–Douglas–Peucker in map metres. A change of zoom never changes the stored curve. */
export function simplify(pts:XZ[],error:number):XZ[] {
  if(pts.length<3) return pts
  const keep=new Set([0,pts.length-1]), stack=[[0,pts.length-1]]
  while(stack.length) {
    const [start,end]=stack.pop()!
    let at=-1,best=error*error
    for(let i=start+1;i<end;i++) {
      const p=pts[i],a=pts[start],b=pts[end]
      const d=dist2(p,mid(a,b,segmentT(p,a,b)))
      if(d>best) { best=d; at=i }
    }
    if(at>=0){keep.add(at);stack.push([start,at],[at,end])}
  }
  return pts.filter((_,i)=>keep.has(i))
}

type CurveBox={
  lo:number,hi:number,left:number,right:number,top:number,bottom:number,
  children?:[CurveBox,CurveBox]
}
/** Contiguous ranges keep the original spline order and share the cut
 * vertex. Leaf capacity only affects query work, never geometric precision. */
function curveBox(points:XZ[],lo:number,hi:number):CurveBox{
  const leafCapacity=8
  if(hi-lo<=leafCapacity){
    const {left,right,top,bottom}=bounds(points.slice(lo,hi+1))
    return {lo,hi,left,right,top,bottom}
  }
  const m=(lo+hi)>>1,a=curveBox(points,lo,m),b=curveBox(points,m,hi)
  return {lo,hi,left:Math.min(a.left,b.left),right:Math.max(a.right,b.right),
    top:Math.min(a.top,b.top),bottom:Math.max(a.bottom,b.bottom),children:[a,b]}
}
function minimumDistance2(p:XZ,box:CurveBox){
  const dx=Math.max(0,box.left-p[0],p[0]-box.right),dz=Math.max(0,box.top-p[1],p[1]-box.bottom)
  return dx*dx+dz*dz
}

/** Shared Hermite tangents for mesh sampling and the control hull. */
function* segments(controls:XZ[]){
  const p=controls.filter((pt,i)=>!i || dist(pt,controls[i-1])>1e-5)
  if(p.length<2)throw Error('路径需要两个不重合的控制点。')
  for(let i=1;i<p.length;i++){
    const a=p[Math.max(0,i-2)],b=p[i-1],c=p[i],d=p[Math.min(p.length-1,i+1)]
    const l=dist(b,c),u=l/(dist(a,b)+l),w=l/(dist(c,d)+l)
    yield {a,b,c,d,l,u,w}
  }
}
/** Equivalent cubic Bezier handles conservatively bound the whole curve. */
export function* curveHull(controls:XZ[],smooth:number):Generator<XZ>{
  for(const {a,b,c,d,u,w} of segments(controls)){
    yield b
    yield [0,1].map(k=>b[k]+lerp(c[k]-b[k],(c[k]-a[k])*u,smooth)/3) as XZ
    yield [0,1].map(k=>c[k]-lerp(c[k]-b[k],(d[k]-b[k])*w,smooth)/3) as XZ
    yield c
  }
}
/** A shared arc-length table aligns kerbs, river banks, lamps, placement and hit tests. */
export class Curve {
  #tree?:CurveBox
  readonly points:XZ[]=[]
  readonly lengths:number[]=[]
  readonly length:number
  constructor(controls:XZ[], smooth=0, maxStep=1) {
    const add=(pt:XZ)=>{
      const n=this.points.length
      this.lengths.push(n?this.lengths[n-1]+dist(this.points[n-1],pt):0)
      this.points.push(pt)
    }
    for(const {a,b,c,d,l,u,w} of segments(controls)){
      if(!this.points.length)add(b)
      const count=clamp(Math.ceil(l/maxStep),1,2048)
      for(let k=1;k<=count;k++) {
        const t=k/count, v=1-t
        // Tangent length follows the local segment, so a short stroke adjoining
        // a long stroke does not turn back on itself.
        const component=(axis:0|1)=>lerp(lerp(b[axis],c[axis],t),
          (1+2*t)*v*v*b[axis]+t*v*v*(c[axis]-a[axis])*u+
          t*t*(3-2*t)*c[axis]-t*t*v*(d[axis]-b[axis])*w, smooth)
        add([component(0),component(1)])
      }
    }
    this.length=this.lengths[this.points.length-1]
  }
  at(t:number, side=0) {
    const s=clamp(t)*this.length
    let lo=0,hi=this.lengths.length-1
    while(lo+1<hi) {
      const m=(lo+hi)>>1
      if(this.lengths[m]<=s) lo=m; else hi=m
    }
    const a=this.points[lo],b=this.points[hi]
    const u=(s-this.lengths[lo])/(this.lengths[hi]-this.lengths[lo])
    const p=mid(a,b,u), before=this.points[Math.max(0,lo-1)], after=this.points[Math.min(hi+1,this.points.length-1)]
    const dx=lerp(b[0]-before[0],after[0]-a[0],u)
    const dz=lerp(b[1]-before[1],after[1]-a[1],u)
    const angle=Math.atan2(dx,dz)
    const right:XZ=[Math.cos(angle),-Math.sin(angle)]
    return {point:[p[0]+right[0]*side,p[1]+right[1]*side] as XZ, right, yaw:angle/deg}
  }
  nearest(p:XZ,flatEnds=false) {
    // A ribbon has straight end cuts. Near a hairpin the Euclidean closest
    // point may be a clipped cap, while a second segment still supports p.
    // For that query retain only local minima on the open polyline.
    const trim=flatEnds&&dist2(this.points[0],this.points.at(-1)!)>=1e-12
    let min=Infinity,length=0,first=Infinity
    const visit=(box:CurveBox)=>{
      if(box.children){
        const [a,b]=box.children,da=minimumDistance2(p,a),db=minimumDistance2(p,b)
        if(da<=db){
          if(da<=min)visit(a)
          if(db<=min)visit(b)
        }else{
          if(db<=min)visit(b)
          if(da<=min)visit(a)
        }
        return
      }
      for(let i=box.lo+1;i<=box.hi;i++){
        const a=this.points[i-1],b=this.points[i],u=segmentT(p,a,b)
        if(trim&&u===0){
          const dot=(p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1])
          const prev=this.points[i-2]
          if(dot<0&&(!prev||(p[0]-a[0])*(a[0]-prev[0])+(p[1]-a[1])*(a[1]-prev[1])<0))continue
        }
        if(trim&&u===1){
          const dot=(p[0]-b[0])*(b[0]-a[0])+(p[1]-b[1])*(b[1]-a[1])
          const next=this.points[i+1]
          if(dot>0&&(!next||(p[0]-b[0])*(next[0]-b[0])+(p[1]-b[1])*(next[1]-b[1])>0))continue
        }
        const dx=p[0]-lerp(a[0],b[0],u),dz=p[1]-lerp(a[1],b[1],u)
        const d=dx*dx+dz*dz
        // On a loop, retain the old linear scan's first-segment tie break.
        if(d<min||d===min&&i<first){
          min=d;first=i;length=lerp(this.lengths[i-1],this.lengths[i],u)
        }
      }
    }
    visit(this.#tree??=curveBox(this.points,0,this.points.length-1))
    return {distance:Math.sqrt(min),t:length/this.length}
  }
}
export function routeCurve(n:Node,route:Route) {
  return new Curve(route.points.map(p=>worldXZ(n,p)),route.curve,.85)
}
