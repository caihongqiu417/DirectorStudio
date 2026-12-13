import type {XY} from './drawing.js'

export function sampleLines(lines:readonly XY[][]):XY[]{
  const pixels:XY[]=[]
  const total=lines.reduce((n,line)=>n+line.reduce((a,p,i)=>a+(i?Math.hypot(p.x-line[i-1].x,p.y-line[i-1].y):0),0),0)
  const spacing=Math.max(3,total/24000)
  for(const line of lines){
    if(line.length)pixels.push(line[0])
    for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i],n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/spacing))
      for(let j=1;j<=n;j++)pixels.push({x:a.x+(b.x-a.x)*j/n,y:a.y+(b.y-a.y)*j/n})
    }
  }
  return pixels
}
/** Align principal axis, retain aspect ratio and spatial arrangement of all strokes. */
export function cells(points:readonly XY[]):number[]{
  if(points.length<4||points.length>80000||!points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))return []
  const cx=points.reduce((n,p)=>n+p.x,0)/points.length,cy=points.reduce((n,p)=>n+p.y,0)/points.length
  let xx=0,xy=0,yy=0
  for(const p of points){const dx=p.x-cx,dy=p.y-cy;xx+=dx*dx;xy+=dx*dy;yy+=dy*dy}
  const theta=Math.atan2(2*xy,xx-yy)*.5,c=Math.cos(theta),s=Math.sin(theta)
  const rotated=points.map(p=>({x:(p.x-cx)*c+(p.y-cy)*s,y:-(p.x-cx)*s+(p.y-cy)*c}))
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
  for(const p of rotated){x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);y0=Math.min(y0,p.y);y1=Math.max(y1,p.y)}
  const span=Math.max(x1-x0,y1-y0)
  if(span<1)return []
  const codes=new Set<number>()
  for(const p of rotated){
    const x=Math.round(7.5+15*(p.x-(x0+x1)/2)/span),y=Math.round(7.5+15*(p.y-(y0+y1)/2)/span)
    codes.add(Math.min(15,Math.max(0,x))+16*Math.min(15,Math.max(0,y)))
  }
  return [...codes]
}
export function distanceMap(cells:number[]):Float32Array{
  const map=new Float32Array(256)
  for(let i=0;i<256;i++){
    let best=256
    for(const j of cells)best=Math.min(best,((i%16)-(j%16))**2+((i>>4)-(j>>4))**2)
    map[i]=Math.sqrt(best)
  }
  return map
}
