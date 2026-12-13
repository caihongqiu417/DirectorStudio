import {z} from 'zod'
import {ShapeUtils, Vector2} from 'three'

const coord=z.number().finite().min(-40).max(40)
const point=z.tuple([coord,coord])
export type PlanePoint=z.infer<typeof point>
const distance=(a:PlanePoint,b:PlanePoint)=>Math.hypot(a[0]-b[0],a[1]-b[1])
function cross(a:PlanePoint,b:PlanePoint,p:PlanePoint){
  return (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
}
function onEdge(a:PlanePoint,b:PlanePoint,p:PlanePoint){
  return Math.abs(cross(a,b,p))<1e-8 &&
    (p[0]-a[0])*(p[0]-b[0])+(p[1]-a[1])*(p[1]-b[1])<=1e-8
}
export function containsPoint(loop:PlanePoint[],p:PlanePoint){
  let inside=false
  for(let i=0,j=loop.length-1;i<loop.length;j=i++){
    const a=loop[j],b=loop[i]
    if(onEdge(a,b,p))return true
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside
  }
  return inside
}
function simple(loop:PlanePoint[]){
  const n=loop.length
  for(let i=0;i<n;i++){
    const a=loop[i],b=loop[(i+1)%n]
    if(distance(a,b)<1e-6)return false
    for(let j=i+2;j<n;j++){
      if(i===0&&j===n-1)continue
      const c=loop[j],d=loop[(j+1)%n]
      if(onEdge(a,b,c)||onEdge(a,b,d)||onEdge(c,d,a)||onEdge(c,d,b)||
        (cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0))return false
    }
  }
  return true
}
const polygon=z.array(point).min(3).max(384).refine(p=>simple(p)&&
  Math.abs(ShapeUtils.area(p.map(([x,y])=>new Vector2(x,y))))>.002,'轮廓过小或线段交叉')
const openLine=z.array(point).min(2).max(384).refine(ps=>ps.every((p,i)=>!i||distance(ps[i-1],p)>1e-6),'线段重合')
const layerFields={
  id:z.string().uuid(),
  wait:z.number().min(.1).max(4),lift:z.number().min(0).max(1),
  spin:z.number().min(-12).max(12),radius:z.number().min(.1).max(5)
}
const layerSchema=z.discriminatedUnion('kind',[
  z.strictObject({...layerFields,kind:z.literal('field'),outline:polygon}),
  z.strictObject({...layerFields,kind:z.literal('prop'),outline:polygon}),
  z.strictObject({...layerFields,kind:z.literal('stroke'),outline:openLine})
])
export type ContourLayer=z.infer<typeof layerSchema>
export const contourDocument=z.strictObject({
  format:z.literal('skillstudio/contours@1'),layers:z.array(layerSchema).max(24)
}).refine(d=>new Set(d.layers.map(l=>l.id)).size===d.layers.length,'对象编号重复')
export type ContourDocument=z.infer<typeof contourDocument>
export function cleanStroke(stroke:PlanePoint[],closed=true){
  const result:PlanePoint[]=[]
  for(const p of stroke)if(!result.length||distance(result.at(-1)!,p)>.018)result.push(p)
  if(closed&&result.length>2&&distance(result[0],result.at(-1)!)<.06)result.pop()
  return result
}
// Split a sparse boundary at the two attachment points and keep the untouched arc.
export function redrawEdge(loop:PlanePoint[],stroke:PlanePoint[],closed=true){
  if(stroke.length<3)throw Error('请从一侧边缘画到另一侧边缘')
  function nearest(p:PlanePoint){
    let best={edge:0,u:0,p:loop[0]},gap=Infinity
    for(let i=0;i<loop.length-(closed?0:1);i++){
      const a=loop[i],b=loop[(i+1)%loop.length],dx=b[0]-a[0],dz=b[1]-a[1]
      let u=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/(dx*dx+dz*dz)))
      const length=distance(a,b)
      if(u*length<.018)u=0
      else if((1-u)*length<.018)u=1
      const q:PlanePoint=u===0?a:u===1?b:[a[0]+dx*u,a[1]+dz*u]
      const d=distance(p,q)
      if(d<gap){gap=d;best={edge:u===1?(i+1)%loop.length:i,u:u===1?0:u,p:q}}
    }
    if(gap>.22)throw Error('笔迹两端需要接上旧轮廓')
    return best
  }
  const first=nearest(stroke[0]),last=nearest(stroke.at(-1)!)
  if(distance(first.p,last.p)<.018)throw Error('请连接两个不同的轮廓点')
  const boundary=loop.flatMap((p,i)=>[p,...[first,last].filter(a=>a.edge===i&&a.u>0).sort((a,b)=>a.u-b.u).map(a=>a.p)])
  const start=boundary.indexOf(first.p),end=boundary.indexOf(last.p)
  if(!closed){
    const a=Math.min(start,end),b=Math.max(start,end),middle=stroke.slice(1,-1)
    return openLine.parse([...boundary.slice(0,a+1),...(start<end?middle:middle.reverse()),...boundary.slice(b)])
  }
  function arc(a:number,b:number){
    const points=[boundary[a]]
    while(a!==b){a=(a+1)%boundary.length;points.push(boundary[a])}
    return points
  }
  const length=(ps:PlanePoint[])=>ps.slice(1).reduce((v,p,i)=>v+distance(p,ps[i]),0)
  const forward=arc(start,end),back=arc(end,start),middle=stroke.slice(1,-1)
  return polygon.parse(length(forward)<=length(back)?[...back,...middle]:[...forward,...middle.reverse()])
}
export type ContourEdit={type:'create';kind:ContourLayer['kind'];points:PlanePoint[]}
  |{type:'reshape'|'edge';id:string;points:PlanePoint[]}
  |{type:'parameters';id:string;values:Partial<Pick<ContourLayer,'wait'|'lift'|'spin'|'radius'>>}
export function proposeContour(current:ContourDocument,edit:ContourEdit){
  if(edit.type==='create'){
    const layer=layerSchema.parse({kind:edit.kind,id:crypto.randomUUID(),outline:cleanStroke(edit.points,edit.kind!=='stroke'),
      wait:1.2,lift:0,spin:edit.kind==='prop'?2.4:0,radius:1.4})
    return {document:contourDocument.parse({...current,layers:[...current.layers,layer]}),id:layer.id}
  }
  if(!current.layers.some(l=>l.id===edit.id))throw Error('选中的对象已不存在')
  const layers=current.layers.map(l=>{
    if(l.id!==edit.id)return l
    if(edit.type==='parameters')return {...l,...edit.values}
    const stroke=cleanStroke(edit.points,edit.type==='reshape'&&l.kind!=='stroke')
    return {...l,outline:edit.type==='edge'?redrawEdge(l.outline,stroke,l.kind!=='stroke'):stroke}
  })
  return {document:contourDocument.parse({...current,layers}),id:edit.id}
}
export function liftAt(layer:ContourLayer,foot:PlanePoint,time:number){
  if(layer.kind!=='field'||!containsPoint(layer.outline,foot))return 0
  const u=(time-layer.wait)/.55
  return u>0&&u<1?layer.lift*4*u*(1-u):0
}

function applyText(doc:ContourDocument,id:string,text:string,geometry:boolean){
  const l=doc.layers.find(l=>l.id===id)
  if(!text.trim())return doc
  if(!l)throw Error('请先画一个对象，或选中已有对象')
  let result=doc
  for(const clause of text.trim().split(/[，,。；;！!]+/).filter(Boolean)){
    const change=(values:Partial<Pick<ContourLayer,'wait'|'lift'|'spin'|'radius'>>)=>{
      result=proposeContour(result,{type:'parameters',id,values}).document
    }
    if(/蓄力|等待/.test(clause)&&/太久|太长|短些|短点|缩短/.test(clause)&&l.kind==='field')change({wait:Math.max(.1,l.wait*.65)})
    else if(/击飞|飞一点|飞起来|抬高/.test(clause)&&l.kind==='field')change({lift:.38})
    else if(/亮|显示/.test(clause)&&/蓄力|范围|这块/.test(clause)&&l.kind==='field')continue
    else if(/转|旋/.test(clause)&&l.kind==='prop'){
      if(/快|慢/.test(clause))change({spin:Math.min(12,Math.max(-12,l.spin*(clause.includes('慢')?.8:1.25)))})
    }else if(/大点|大一点|长点|长一点|更长/.test(clause)&&l.kind==='prop'){
      if(!geometry)result=proposeContour(result,{type:'reshape',id,points:l.outline.map(([x,z])=>[x*1.2,z*1.2])}).document
    }else throw Error('这句话还不能映射到选中对象。可清空文字，只用笔迹预览。')
  }
  return result
}
export interface ContourRequest {
  selectedId:string
  frame:number
  fps:number
  text:string
  edit?:ContourEdit
}
// Points are already in the selected object's frame-local drawing plane.
export function previewContour(current:ContourDocument,input:ContourRequest){
  if(!Number.isInteger(input.frame)||input.frame<0||!Number.isFinite(input.fps)||input.fps<=0)throw Error('无效作品时刻')
  if(input.edit&&input.edit.type!=='create'&&input.edit.id!==input.selectedId)throw Error('笔迹与选中的对象不一致')
  const next=input.edit?proposeContour(current,input.edit):{document:current,id:input.selectedId}
  return {id:next.id,frame:input.frame,time:input.frame/input.fps,
    document:applyText(next.document,next.id,input.text,!!input.edit&&input.edit.type!=='parameters')}
}
export function affectedByContour(l:ContourLayer,foot:PlanePoint,origin:PlanePoint){
  return l.kind==='field'?containsPoint(l.outline,foot):l.kind==='prop'&&distance(origin,foot)<=l.radius
}
