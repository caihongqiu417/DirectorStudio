import {Curve,deg,dist} from './geometry.js'
import {boundary,side,touches} from './corridor.js'
import {xz,type XZ} from './model.js'

type Facing='forward'|'left'|'right'|'fixed'|'inward'|'outward'
type Station={at:XZ,yaw:number}
const tolerance=1e-5 // metres, the coincident-point threshold used by Curve

/** Exclude non-neighbouring contacts, including a vertex touching another
 * edge. An adjacent reversal is checked separately, even at the seam. */
function requireSimple(loop:XZ[]){
  const edges=loop.map((a,i)=>({i,edge:boundary([a,loop[(i+1)%loop.length]],0,false)}))
  edges.sort((a,b)=>a.edge.box.left-b.edge.box.left)
  const work={edges:0,error:'圈的转折太多，请简化后重画。'}
  for(const [k,{i,edge}] of edges.entries()){
    for(let n=k+1;n<edges.length;n++){
      const other=edges[n]
      if(other.edge.box.left>edge.box.right+tolerance)break
      const gap=Math.abs(i-other.i)
      if(gap===1||gap===loop.length-1)continue
      if(touches(edge.points[0],edge.points[1],other.edge,tolerance,work))
        throw Error('圈有交叉或重叠，分不清内外。请重画不交叉的圈，或换成固定朝向。')
    }
  }
}

function controls(points:XZ[],closed:boolean){
  if(!Array.isArray(points)||typeof closed!=='boolean')throw Error('请在地面画一条线或一个圈。')
  const line:XZ[]=[]
  for(const p of points){
    if(!xz.safeParse(p).success)throw Error('笔迹坐标无效，请在地图内重画。')
    if(!line.length||dist(line.at(-1)!,p)>tolerance)line.push(p)
  }
  if(closed)while(line.length>1&&dist(line[0],line.at(-1)!)<=tolerance)line.pop()
  if(line.length<(closed?3:2))throw Error(closed?'圈至少需要三个不同的点。':'请画一条有长度的线。')
  if(!closed&&dist(line[0],line.at(-1)!)<=tolerance)
    throw Error('线的两端重合。请分开起点和终点，或改用画圈。')
  for(let i=closed?0:1;i<line.length-(closed?0:1);i++){
    const a=line.at(i-1)!,b=line[i],c=line[(i+1)%line.length]
    const dot=(b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])
    if(dot<0&&Math.abs(side(a,b,c))<1e-9*dist(a,b)*dist(b,c))
      throw Error('笔迹沿原路折返，请拉开转角后重画。')
  }
  return line
}

/** XZ arc length and pitch in metres. Yaw is in degrees, from +Z towards
 * +X. Left/right are the walker's hands: walking east (+X), left faces
 * north (-Z). A positive XZ signed area puts the inside on the right. */
export function patternStations(points:XZ[],closed:boolean,count:number,facing:Facing):
  {length:number,pitch:number,stations:Station[]}{
  const min=closed?3:2
  if(!Number.isInteger(count)||count<min||count>128)
    throw Error('请填写 '+min+' 到 128 之间的整数件数。')
  if(!['forward','left','right','fixed','inward','outward'].includes(facing))
    throw Error('请选择有效的物件朝向。')
  const radial=facing==='inward'||facing==='outward'
  if(radial&&!closed)throw Error('只有画圈时才能朝内或朝外，请换个朝向。')
  const line=controls(points,closed)
  let offset=facing==='left'?90:facing==='right'?-90:0
  if(radial){
    requireSimple(line)
    // Use the first point as origin for small loops far from the map centre.
    let twice=0
    for(let i=2;i<line.length;i++)twice+=side(line[0],line[i-1],line[i])
    if(Math.abs(twice)<tolerance*tolerance)throw Error('圈没有围出足够的面积，请画大一些。')
    offset=Math.sign(twice)*(facing==='inward'?-90:90)
  }
  if(closed)line.push(line[0])
  // Preserve every corner. A straight segment needs no subdivision.
  const curve=new Curve(line,0,Infinity),length=curve.length
  const intervals=closed?count:count-1,pitch=length/intervals
  const sample=(t:number)=>curve.at(closed?(t<0?t+1:t>=1?t-1:t):t).point
  // Walk the arc table once. Stop each probe before the next bend so a
  // narrow notch cannot flip the inward normal. At a vertex use equal
  // distances on BOTH incident segments, irrespective of pen density.
  const arc=curve.lengths
  let k=0
  const stations=Array.from({length:count},(_,i):Station=>{
    const t=i/intervals,at=sample(t)
    if(facing==='fixed')return {at,yaw:0}
    const s=t*length
    while(k+1<arc.length&&arc[k+1]<=s+1e-8)k++
    const before=s-arc[k]>1e-8?arc[k]:k?arc[k-1]:closed?arc.at(-2)!-length:-Infinity
    const after=arc[k+1]??Infinity
    // Open ends clamp to one-sided samples. The 20 cm cap is in metres.
    const dt=Math.min(pitch/4,.2,s-before,after-s)/length
    const a=sample(t-dt),b=sample(t+dt)
    if(dist(a,b)<1e-10)throw Error('转弯太急，无法判断朝向。请拉开转角或改用固定朝向。')
    const angle=Math.atan2(b[0]-a[0],b[1]-a[1])/deg+offset
    return {at,yaw:angle>180?angle-360:angle<=-180?angle+360:angle||0}
  })
  return {length,pitch,stations}
}
