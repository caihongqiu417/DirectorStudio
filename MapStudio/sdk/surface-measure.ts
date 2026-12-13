import type {XYZ,RestSurface} from './model.js'

type Triangle=readonly [XYZ,XYZ,XYZ]
type Fragment={triangle:Triangle,low:number,area:number}
type Cell={high:number,fragments:Fragment[]}
type Point=[number,number]

// All lengths are relative to model height. The grid proposes rectangles,
// never support from isolated hits. Each kept cell must be covered in full.
const resolution=128
const band=.0015
const maxSlope=.06
const areaTolerance=1e-9
// Independent of device speed. Highly overlapping triangles can cost much
// more than a dense but well-behaved scan with the same number of vertices.
export const topMeasurementBudget=Object.freeze({
  triangles:250_000,clipping:1_500_000,fragments:120_000,coverage:1_000_000,
})
type Budget=Record<keyof typeof topMeasurementBudget,number>
const chunkSize=4096

/** Clip XYZ against one side of the cell, retaining the varying elevation.
 * This also works for vertical obstructions with zero projected area. */
function trim(poly:readonly XYZ[],axis:0|2,at:number,sign:number):readonly XYZ[]{
  let prev=poly[poly.length-1],p=(prev[axis]-at)*sign
  const result:XYZ[]=[]
  for(const next of poly){
    const q=(next[axis]-at)*sign
    if((p<0&&q>0)||(p>0&&q<0)){
      const t=p/(p-q)
      result.push([prev[0]+(next[0]-prev[0])*t,prev[1]+(next[1]-prev[1])*t,prev[2]+(next[2]-prev[2])*t])
    }
    if(q>=0)result.push(next)
    prev=next;p=q
  }
  return result
}
function projected(poly:readonly XYZ[]){
  let twice=0
  const a=poly[0]
  for(let i=2;i<poly.length;i++){
    const b=poly[i-1],c=poly[i]
    twice+=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2])
  }
  return twice*.5
}

/** Subtract the projected triangle from a convex polygon. Only the inside of
 * a half-plane proceeds to the next edge. Retaining every outside piece
 * prevents coincident faces from hiding a gap elsewhere in the same cell. */
function subtract(poly:Point[],tri:Triangle,rest:Point[][],budget:Budget){
  for(let k=0;k<3&&poly.length>=3;k++){
    if((budget.coverage-=poly.length)<0)return
    const a=tri[k],b=tri[(k+1)%3],dx=b[0]-a[0],dz=b[2]-a[2]
    const signed=([x,z]:Point)=>dz*(x-a[0])-dx*(z-a[2])
    const inner:Point[]=[],outer:Point[]=[]
    let prev=poly[poly.length-1],p=signed(prev)
    for(const cur of poly){
      const q=signed(cur)
      if((p<0&&q>0)||(p>0&&q<0)){
        const t=p/(p-q),hit:Point=[prev[0]+(cur[0]-prev[0])*t,prev[1]+(cur[1]-prev[1])*t]
        inner.push(hit);outer.push(hit)
      }
      if(q>=0)inner.push(cur)
      if(q<=0)outer.push(cur)
      prev=cur;p=q
    }
    if(outer.length>=3)rest.push(outer)
    poly=inner
  }
}
function covered(cell:Cell,x:number,z:number,step:number,budget:Budget){
  const fragments=cell.fragments.filter(f=>f.low>=cell.high-band)
  const area=step*step
  if(fragments.reduce((s,f)=>s+f.area,0)<area*(1-areaTolerance))return false
  let pieces:Point[][]=[[[x,z],[x+step,z],[x+step,z+step],[x,z+step]]]
  for(const f of fragments){
    const rest:Point[][]=[]
    for(const piece of pieces){
      subtract(piece,f.triangle,rest,budget)
      if(budget.coverage<0)return false
    }
    if(!rest.length)return true
    if(rest.length>64)return false // conservatively decline very fragmented surfaces
    pieces=rest
  }
  let missing=0
  for(const piece of pieces){
    const a=piece[0]
    for(let i=2;i<piece.length;i++){
      const b=piece[i-1],c=piece[i]
      missing+=Math.abs((b[1]-a[1])*(c[0]-a[0])-(b[0]-a[0])*(c[1]-a[1]))*.5
    }
  }
  return missing<=area*areaTolerance
}

/** Largest axis-aligned rectangle at a common elevation. The two overlapping
 * bands avoid splitting a slightly uneven top on a quantisation boundary. */
function largest(levels:Float64Array,cols:number,rows:number,min:number){
  const heights=new Int32Array(cols+1),stack=new Int32Array(cols+1)
  let best={x:0,z:0,w:0,d:0}
  for(const offset of [0,.5]){
    heights.fill(0)
    const key=(v:number)=>Math.floor(v/band+offset)
    for(let z=0;z<rows;z++){
      let top=0,runStart=0
      for(let x=0;x<=cols;x++){
        const i=z*cols+x,value=x<cols?levels[i]:NaN
        const same=x>0&&key(value)===key(levels[i-1])
        heights[x]=Number.isFinite(value)?(z&&key(value)===key(levels[i-cols])?heights[x]+1:1):0
        while(top&&(!same||heights[stack[top-1]]>=heights[x])){
          const end=stack[--top],d=heights[end],left=top?stack[top-1]+1:0
          const start=Math.max(left,runStart),w=x-start
          if(w>=min&&d>=min&&w*d>best.w*best.d)best={x:start,z:z+1-d,w,d}
        }
        if(!same)runStart=x
        stack[top++]=x
      }
    }
  }
  return best
}

/** Input is the complete, centred variant, transformed to unit height and
 * rested on Y=0. Winding determines support, both sides block overhead.
 * Budget exhaustion returns no rectangles; a partial scene is never safe. */
export function measureTops(triangles:Iterable<Triangle>,onLimit?:(reason:keyof Budget)=>void):RestSurface[]{
  const budget:Budget={...topMeasurementBudget}
  const skip=(reason:keyof Budget):RestSurface[]=>{onLimit?.(reason);return []}
  if(Array.isArray(triangles)&&triangles.length>budget.triangles)return skip('triangles')
  // Snapshot values, not references: callers may reuse three scratch vertices
  // in a streaming importer. Packed input storage is capped at about 18 MB.
  const chunks:Float64Array[]=[]
  let count=0
  let left=Infinity,right=-Infinity,back=Infinity,front=-Infinity
  for(const triangle of triangles){
    if(count>=budget.triangles)return skip('triangles')
    if(triangle.length!==3)throw Error('承托面需要三角形。')
    let at=(count%chunkSize)*9
    if(!at)chunks.push(new Float64Array(9*chunkSize))
    const buffer=chunks[chunks.length-1]
    for(const [x,y,z] of triangle){
      if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))throw Error('承托面顶点必须为有限数值。')
      buffer[at++]=x;buffer[at++]=y;buffer[at++]=z
      left=Math.min(left,x);right=Math.max(right,x);back=Math.min(back,z);front=Math.max(front,z)
    }
    count++
  }
  const width=right-left,depth=front-back
  if(!(width>0&&depth>0))return []
  const step=Math.max(width,depth)/resolution
  if(!Number.isFinite(step)||step<=0)return []
  const cols=Math.floor(width/step+1e-9),rows=Math.floor(depth/step+1e-9)
  const min=Math.max(3,Math.ceil(Math.max(.065,.08*Math.min(width,depth))/step))
  const minArea=Math.max(.012,.02*width*depth)
  if(cols<min||rows<min)return []
  const cells:Cell[]=Array.from({length:cols*rows},()=>({high:-Infinity,fragments:[]}))
  for(let k=0;k<count;k++){
    const block=chunks[Math.floor(k/chunkSize)],start=(k%chunkSize)*9
    const a:XYZ=[block[start],block[start+1],block[start+2]]
    const b:XYZ=[block[start+3],block[start+4],block[start+5]]
    const c:XYZ=[block[start+6],block[start+7],block[start+8]]
    const triangle:Triangle=[a,b,c]
    if(Math.max(a[1],b[1],c[1])<=0)continue
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2]
    const ex=c[0]-a[0],ey=c[1]-a[1],ez=c[2]-a[2]
    const ny=dz*ex-dx*ez
    const supports=ny>0&&Math.hypot(dy*ez-dz*ey,dx*ey-dy*ex)<=ny*maxSlope
    const z0=Math.max(0,Math.floor((Math.min(a[2],b[2],c[2])-back)/step))
    const z1=Math.min(rows-1,Math.floor((Math.max(a[2],b[2],c[2])-back)/step))
    for(let j=z0;j<=z1;j++){
      if(--budget.clipping<0)return skip('clipping')
      const z=back+j*step
      const piece=trim(triangle,2,z,1)
      if(!piece.length)continue
      const strip=trim(piece,2,z+step,-1)
      if(!strip.length)continue
      let lo=Infinity,hi=-Infinity
      for(const p of strip){lo=Math.min(lo,p[0]);hi=Math.max(hi,p[0])}
      const x0=Math.max(0,Math.floor((lo-left)/step)),x1=Math.min(cols-1,Math.floor((hi-left)/step))
      for(let i=x0;i<=x1;i++){
        if(--budget.clipping<0)return skip('clipping')
        const x=left+i*step
        const half=trim(strip,0,x,1)
        if(!half.length)continue
        const cut=trim(half,0,x+step,-1)
        if(!cut.length)continue
        let low=Infinity,high=-Infinity
        for(const p of cut){low=Math.min(low,p[1]);high=Math.max(high,p[1])}
        const cell=cells[j*cols+i]
        cell.high=Math.max(cell.high,high)
        if(supports&&low>=cell.high-band){
          const area=projected(cut)
          if(area>0){
            if(--budget.fragments<0)return skip('fragments')
            cell.fragments.push({triangle,low,area})
          }
        }
      }
    }
  }
  const levels=new Float64Array(cells.length).fill(NaN)
  for(let k=0;k<cells.length;k++){
    const c=cells[k]
    if(c.high>0&&c.fragments.length&&covered(c,left+(k%cols)*step,back+Math.floor(k/cols)*step,step,budget))levels[k]=c.high
    if(budget.coverage<0)return skip('coverage')
  }
  const result:RestSurface[]=[]
  while(result.length<8){
    const {x,z,w,d}=largest(levels,cols,rows,min)
    if(!w||w*d*step*step<minArea)break
    let y=-Infinity
    for(let j=z;j<z+d;j++)for(let i=x;i<x+w;i++){
      const k=j*cols+i
      y=Math.max(y,levels[k]);levels[k]=NaN
    }
    const inset=step*.10
    result.push({center:[left+(x+w/2)*step,y,back+(z+d/2)*step],width:step*w-2*inset,depth:step*d-2*inset})
  }
  return result
}
