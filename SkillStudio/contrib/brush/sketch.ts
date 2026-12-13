import type {PlanePoint} from './contours'
// Trace grid-cell edges at a bounded resolution. Interior loops are holes in the ink;
// this editor imports the outside silhouette of one selected object.
export async function readSketch(file:File):Promise<PlanePoint[]>{
  const img=await createImageBitmap(file)
  try{
    const c=document.createElement('canvas'),scale=88/Math.max(img.width,img.height)
    c.width=Math.max(1,Math.round(img.width*scale))+4
    c.height=Math.max(1,Math.round(img.height*scale))+4
    const ctx=c.getContext('2d')!
    ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height)
    ctx.drawImage(img,2,2,c.width-4,c.height-4)
    const {data}=ctx.getImageData(0,0,c.width,c.height)
    const w=c.width,h=c.height,background=data.slice((2*w+2)*4,(2*w+2)*4+3)
    function ink(x:number,y:number){
      if(x<2||y<2||x>=w-2||y>=h-2)return false
      const i=(y*w+x)*4
      return Math.max(...background.map((v,k)=>Math.abs(data[i+k]-v)))>48
    }
    const edges=new Map<number,number[]>()
    function edge(ax:number,ay:number,bx:number,by:number){
      const a=ay*(w+1)+ax,b=by*(w+1)+bx
      const list=edges.get(a)??[];list.push(b);edges.set(a,list)
    }
    for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
      if(!ink(x,y))continue
      if(!ink(x,y-1))edge(x,y,x+1,y)
      if(!ink(x+1,y))edge(x+1,y,x+1,y+1)
      if(!ink(x,y+1))edge(x+1,y+1,x,y+1)
      if(!ink(x-1,y))edge(x,y+1,x,y)
    }
    const loops:{points:PlanePoint[];area:number}[]=[]
    while(edges.size){
      const first=edges.keys().next().value!,points:PlanePoint[]=[]
      let id=first
      do{
        points.push([id%(w+1),Math.floor(id/(w+1))])
        const targets=edges.get(id)
        if(!targets?.length)throw Error('草图边界断开，请直接描出轮廓')
        const next=targets.pop()!
        if(!targets.length)edges.delete(id)
        id=next
      }while(id!==first)
      const area=points.reduce((s,p,i)=>{const q=points[(i+1)%points.length];return s+p[0]*q[1]-q[0]*p[1]},0)/2
      if(area>4)loops.push({points,area})
    }
    loops.sort((a,b)=>b.area-a.area)
    if(!loops.length||loops[1]?.area>loops[0].area*.15)throw Error('请提供浅色底上单一、连通的轮廓')
    const p=loops[0].points
    const corners=p.filter((b,i)=>{const a=p[(i+p.length-1)%p.length],c=p[(i+1)%p.length];return (b[0]-a[0])*(c[1]-b[1])!==(b[1]-a[1])*(c[0]-b[0])})
    const min=Math.min(...corners.map(p=>p[0])),mid=(Math.min(...corners.map(p=>p[1]))+Math.max(...corners.map(p=>p[1])))/2
    return corners.map(([x,y])=>[.30+(x-min)*.021,(y-mid)*.021])
  }finally{img.close()}
}
