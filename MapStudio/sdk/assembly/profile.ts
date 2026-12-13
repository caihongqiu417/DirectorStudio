import { z } from 'zod'
import { bounds, clamp, deg, dist, edgeDistance, horizontal, makeId, mid, polygonArea, rotate,
  segmentT, surface, xz, xyz, type Compiled, type XYZ, type XZ } from '../index.js'

const key=z.string().regex(/^[A-Za-z0-9-]{1,16}$/)
export const doorSchema=z.strictObject({
  edge:key, t:z.number().min(0).max(1), width:z.number().positive().max(30), height:z.number().positive().max(30)
})
/** 米制。height 是单层净高，width 是通道全宽，rise 是起终点高差。
 * bay 限制相邻模块接头的最大距离，gap 只用于非承重的铺面分缝 */
export const parameterSchema=z.strictObject({
  kind:z.enum(['wall','solid','deck','corridor']).default('wall'),
  height:z.number().min(.1).max(40).default(3),
  thickness:z.number().min(.08).max(2).default(.28),
  levels:z.number().int().min(1).max(12).default(1),
  width:z.number().min(.8).max(20).default(3),
  bay:z.number().min(.4).max(20).default(2.5),
  gap:z.number().min(0).max(.05).default(.012),
  lift:z.number().min(0).max(200).default(0),
  rise:z.number().min(-100).max(100).default(0),
  smooth:z.number().min(0).max(1).default(0),
  roof:z.boolean().default(true),
  surface:surface.default('plaster'), trim:surface.default('wood'), tiles:surface.default('roof'),
  openings:z.array(doorSchema).max(128).default([]),
  finishes:z.record(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),surface).default({})
})
export type AssemblyParameters=z.input<typeof parameterSchema>
export const sketchSchema=z.strictObject({
  points:z.array(xz).min(2).max(128), keys:z.array(key).min(2).max(128).optional(),
  closed:z.boolean().default(false), origin:xyz.optional(), yaw:z.number().min(-36000).max(36000).default(0)
})
export type AssemblySketch=z.input<typeof sketchSchema>
export const recipeSchema=z.strictObject({
  id:z.string().regex(/^asm_[a-z0-9]{16}$/),
  sketch:sketchSchema.required({origin:true,keys:true}), parameters:parameterSchema
})
export type Recipe=z.infer<typeof recipeSchema>
export type Feedback={kind:'info'|'warning'|'error',text:string,edge?:string}
export class AssemblyError extends Error {
  readonly feedback:Feedback[]
  constructor(text:string,edge?:string){
    super(text)
    this.feedback=[{kind:'error',text,edge}]
  }
}
export function check(value:unknown,text:string,edge?:string):asserts value {
  if(!value)throw new AssemblyError(text,edge)
}
export function add(a:XZ,b:XZ,k=1):XZ{return [a[0]+b[0]*k,a[1]+b[1]*k]}
export function dot(a:XZ,b:XZ){return a[0]*b[0]+a[1]*b[1]}
// 米和度在离散决策时统一到整数微单位。正好落在接口上的端点属于已有一跨
export function divisions(extent:number,limit:number){
  return Math.ceil(Math.round(extent*1e6)/Math.round(limit*1e6))
}
function unit(a:XZ,b:XZ):XZ{
  const length=dist(a,b)
  check(length>=.04,'两个转角离得太近，请拉开一点。')
  return [(b[0]-a[0])/length,(b[1]-a[1])/length]
}
export function snapCorner(p:XZ,candidates:XZ[],radius=.35):XZ{
  let best=p
  for(const q of candidates){
    const d=dist(p,q)
    if(d<=radius){radius=d;best=q}
  }
  return [...best]
}
export function place(s:Recipe['sketch'],p:XZ){
  return add(horizontal(s.origin),rotate(p,s.yaw))
}
export function worldPoints({sketch:s}:Recipe){
  return s.points.map(p=>place(s,p))
}
/** 默认接收地表笔迹的世界 XZ。显式传 origin 时调用者传入局部 XZ，允许复制、转向后原样重建 */
export function createRecipe(site:Compiled,input:AssemblySketch,params:AssemblyParameters):Recipe{
  const s=sketchSchema.parse(input)
  if(s.points.length>2&&dist(s.points[0],s.points.at(-1)!)<1e-6){
    s.points.pop();s.keys?.pop();s.closed=true
  }
  const c=bounds(s.points).center
  const origin:XYZ=s.origin??[c[0],site.ground.floor(s.points[0]),c[1]]
  const points=s.origin?s.points:s.points.map(p=>rotate(add(p,c,-1),-s.yaw))
  const keys=s.keys??points.map((_,i)=>'p'+i)
  return recipeSchema.parse({id:makeId('asm'),sketch:{...s,origin,points,keys},parameters:params})
}
export type Span={
  edge:string,token:string, from:number,to:number, a:XZ,b:XZ,axis:XZ,normal:XZ,
  length:number,yaw:number,start:number,end:number
}
function intersects(a:XZ,b:XZ,c:XZ,d:XZ){
  const side=(p:XZ,q:XZ,r:XZ)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0])
  return side(a,b,c)*side(a,b,d)<0&&side(c,d,a)*side(c,d,b)<0
}
/** 在拐点两边各裁去一段，二次曲线与两侧线段相切。中间直段仍归原边所有，
 * 所以开口与铺板可沿原边定位。闭环的末角与首角也按相同规则处理 */
export function spans(recipe:Recipe,half:number){
  // 测弧长、分跨、斜切全部使用源笔迹局部坐标。平移和朝向只参与最终放置
  const {parameters:p,sketch:{closed,keys,points}}=recipe
  check(keys.length===points.length&&new Set(keys).size===points.length,'每个转角都需要独立的编号。')
  check(!closed||points.length>=3&&polygonArea(points)>.001,'至少画三个围出面积的点。')
  const n=points.length, edges=closed?n:n-1
  const cuts=points.map((a,i)=>{
    if(!p.smooth||!closed&&(i===0||i===n-1))return {in:a,out:a}
    const b=points[(i+n-1)%n],c=points[(i+1)%n]
    const trim=.42*p.smooth*Math.min(dist(a,b),dist(a,c))
    const u=unit(a,b),v=unit(a,c)
    return dot(u,v)<-.99999||trim<.12?{in:a,out:a}:{in:add(a,u,trim),out:add(a,v,trim)}
  })
  const result:Span[]=[]
  for(let i=0;i<edges;i++){
    const j=(i+1)%n,edge=keys[i],x=points[i],y=points[j],a=cuts[i].out,b=cuts[j].in
    const push=(a:XZ,b:XZ,token:string,from:number,to:number)=>{
      const axis=unit(a,b),normal:XZ=[-axis[1],axis[0]]
      result.push({a,b,edge,token,from,to,axis,normal,length:dist(a,b),
        yaw:-Math.atan2(axis[1],axis[0])/deg||0,start:0,end:0})
    }
    push(a,b,edge,segmentT(a,x,y),segmentT(b,x,y))
    const c=cuts[j].out
    if(c===b)continue
    const angle=Math.acos(clamp(-dot(unit(y,b),unit(y,c)),-1,1))
    // 每段最多转约 15°，极短圆角减少分段以避免生成比接口更小的面
    const count=Math.max(2,Math.min(divisions(angle/deg,15),Math.floor(dist(b,c)/.08)))
    let prev=b
    for(let k=1;k<=count;k++){
      const t=k/count,q=mid(mid(b,y,t),mid(y,c,t),t)
      push(prev,q,edge+'_c'+k,1,1)
      prev=q
    }
  }
  for(let i=0;i<result.length;i++){
    const r=result[i]
    if(i||closed){
      const prev=result[(i+result.length-1)%result.length]
      // 横向偏移 d 后两段的交点沿切向移动 d*tan(转角/2)，两端共用同一斜切面
      const cos=dot(prev.axis,r.axis)
      check(cos>-.5,'转角太尖，会产生长刺。请展开折角或顺着弯走。',r.edge)
      prev.end=r.start=dot(prev.normal,r.axis)/(1+cos)
    }
  }
  for(let i=0;i<result.length;i++){
    const r=result[i]
    check(r.length>half*(Math.abs(r.start)+Math.abs(r.end))+.02,'弯内侧放不下，请拉长短边或缩小宽度。',r.edge)
    // 裁完角再检验远端交叠，邻接的弯道小段允许在共边接触
    const corners=strip(r,0,r.length,half)
    for(let j=0;j<i-1;j++){
      if(closed&&i===result.length-1&&j===0)continue
      const t=result[j]
      const other=strip(t,0,t.length,half)
      const touch=corners.some((v,k)=>other.some((w,l)=>intersects(v,corners[(k+1)%4],w,other[(l+1)%4]))||edgeDistance(v,other)<1e-6)
      check(!touch,'两段相交或挤在一起，请挪开转角。',r.edge)
    }
  }
  return result
}
export function strip(r:Span,a:number,b:number,half:number):XZ[]{
  return [[a,-half],[b,-half],[b,half],[a,half]].map(([u,d],i)=>{
    const cut=(i===0||i===3)?(a===0?r.start*d:0):(b===r.length?-r.end*d:0)
    return add(add(r.a,r.axis,u+cut),r.normal,d)
  })
}
