import {deg,horizontal,inside,edgeDistance,rect,rotate,type Node,type XZ,type XYZ} from '../index.js'
import {add,check} from './profile.js'

export type Contact={id:string,walkable:boolean,overhead:boolean}
/** 可供其它引擎直接消费的棱柱。原点是底面中心，绕局部 Z 抬起后绕 Y 转向。
 * 从 footprint 的每个 [x,z] 沿局部 Y 拉伸 height 米，所有面的边界都属于实体 */
export type Prism=Contact&{origin:XYZ,yaw:number,roll:number,footprint:XZ[],height:number}
export type Interval={low:number,high:number}

/** 同一 shape 同时产生可见几何与碰撞源数据，不走编译器的轴平行高度近似。
 * 拆分后的独立节点也可使用此接口。支持组装器输出的两种实体与单轴坡度 */
export function prismOf(n:Node,contact:Contact):Prism{
  const b=n.body
  check(n.id===contact.id&&n.rotation[0]===0&&b.kind==='shape'&&(b.shape==='box'||b.shape==='extrusion'),
    '棱柱需要同一编号的方体或拉伸轮廓，且只可转向与沿局部 X 抬坡。')
  const [sx,sy,sz]=n.scale
  const line=b.shape==='extrusion'?b.area!:rect([0,0],b.width,b.depth)
  return {id:n.id,walkable:contact.walkable,overhead:contact.overhead,origin:[...n.position],
    yaw:n.rotation[1],roll:n.rotation[2],height:b.height*sy,footprint:line.map(([x,z])=>[x*sx,z*sz])}
}

/** 世界竖线穿过实体的所有区间。逆转 yaw 后，令 q 为局部高度，
 * x=(u+q sin)/cos，y=origin.y+u tan+q/cos。沿同一横截面切割轮廓，
 * 板边、凹槽和倾斜端面共用这一套方程。竖直墙可以按行人半径扩张 */
export function sectionsAt(prism:Prism,p:XZ,radius=0):Interval[]{
  const {footprint:area,origin,yaw,roll,height}=prism
  const [u,v]=rotate(add(p,horizontal(origin),-1),-yaw)
  // 与 shape 的 8 位小数坐标精度一致，共边不产生裂隙
  const quantum=1e-8
  if(!roll){
    const q:XZ=[u,v]
    return inside(q,area)||edgeDistance(q,area)<=radius+quantum?[{low:origin[1],high:origin[1]+height}]:[]
  }
  const cos=Math.cos(roll*deg),sin=Math.sin(roll*deg)
  const low=origin[1]+u*sin/cos
  const hits:number[]=[0,height]
  for(let i=0;i<area.length;i++){
    const [x,z]=area[i],[x2,z2]=area[(i+1)%area.length]
    if(v<Math.min(z,z2)-quantum||v>Math.max(z,z2)+quantum)continue
    const cut=(a:number)=>{
      const q=(a*cos-u)/sin
      if(q>0&&q<height)hits.push(q)
    }
    if(z===z2){cut(x);cut(x2)}
    else cut(x+(x2-x)*(v-z)/(z2-z))
  }
  hits.sort((a,b)=>a-b)
  const result:Interval[]=[]
  const includes=(q:number)=>{
    const point:XZ=[(u+q*sin)/cos,v]
    return inside(point,area)||edgeDistance(point,area)<=quantum
  }
  // 棱柱是闭集。竖线仅在板端的上棱相切时截面退化为单点，仍可承重
  for(let i=0;i<hits.length;i++){
    const a=hits[i],b=hits[i+1]
    const interval=b>a&&includes((a+b)/2)
    if(!interval&&!includes(a))continue
    const y0=low+a/cos,y1=interval?low+b/cos:y0,prior=result.at(-1)
    if(prior&&prior.high===y0)prior.high=y1
    else result.push({low:y0,high:y1})
  }
  return result
}
