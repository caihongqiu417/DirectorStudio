import {z} from 'zod'
import {fields,projectSchema,pt,type Project} from './document.js'

type XY=[number,number]
type XYZ=[number,number,number]
type Ink=NonNullable<Project['ink']>[number]
const num=z.number().finite()
const pair=z.tuple([num,num]),vec=z.tuple([num,num,num])
const axis=num.min(-40).max(40)
const layer=z.object({
  id:z.string(),kind:z.enum(['field','prop','stroke']),
  outline:z.array(z.tuple([axis,axis])).min(2).max(384),
  wait:num.min(.1).max(4),lift:num.min(0).max(1),spin:num.min(-12).max(12),radius:num.min(.1).max(5)
})
const work=z.object({
  format:z.literal('gesture/work@1'),project:projectSchema,
  contours:z.object({format:z.literal('skillstudio/contours@1'),layers:z.array(layer).max(24)})
})
const frame=z.object({
  format:z.literal('gesture/frame-ink@1'),work,frame:z.int().nonnegative(),fps:z.int().positive(),
  camera:z.object({eye:vec,focus:vec,up:vec,verticalFovDeg:num.gt(0).lt(180),cssExtent:z.tuple([num.positive(),num.positive()])}),
  selection:z.object({nodeId:z.string(),actorId:z.int(),phase:z.literal('spin'),localToWorld:z.array(num).length(16),
    bladeEndpoints:z.object({grip:pair,tip:pair})}),
  strokes:z.object({lassoCss:z.array(pair).min(1),outlineCss:z.array(pair).min(2)})
})
type Packet=z.infer<typeof frame>

const sub=(a:XYZ,b:XYZ):XYZ=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const dot=(a:XYZ,b:XYZ)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=([x,y,z]:XYZ,[a,b,c]:XYZ):XYZ=>[y*c-z*b,z*a-x*c,x*b-y*a]
function unit(a:XYZ):XYZ{
  const n=Math.hypot(...a)
  if(n<1e-9)throw Error('旧稿的相机方向无效')
  return [a[0]/n,a[1]/n,a[2]/n]
}

// 对齐 contrib/gesture/cross-input.mjs 的透视相机和列主序 localToWorld。
// 由实际两端的屏幕投影计算轮廓相对长度，不把世界米数直接当作倍率。
function projectedScale({camera,selection,strokes}:Packet,scale:number){
  const {eye,focus,up,verticalFovDeg,cssExtent:[w,h]}=camera
  const forward=unit(sub(focus,eye)),right=unit(cross(forward,up)),vertical=cross(right,forward)
  const focal=h/(2*Math.tan(verticalFovDeg*Math.PI/360))
  const m=selection.localToWorld
  function pixel([x,z]:XY):XY{
    const at=(row:number)=>m[row]*x+m[row+8]*z+m[row+12]
    const a=at(3),v=sub([at(0)/a,at(1)/a,at(2)/a],eye)
    const depth=dot(v,forward)
    if(!Number.isFinite(depth)||depth<=0)throw Error('旧稿的道具不在相机前方')
    return [w/2+focal*dot(v,right)/depth,h/2-focal*dot(v,vertical)/depth]
  }
  const [x,y]=pixel(selection.bladeEndpoints.grip),[u,v]=pixel(selection.bladeEndpoints.tip)
  const dx=u-x,dy=v-y,length2=dx*dx+dy*dy
  if(length2<1e-8)return
  const extent=Math.max(...strokes.outlineCss.map(([a,b])=>((a-x)*dx+(b-y)*dy)/length2))
  return Math.round(scale*extent*100)/100
}

// 旧版按 XZ 多边形内的角色中心命中，layer.radius 是显示参数。
// 以多边形面积重心和平均径向距离近似当前圆形区域，原轮廓另存。
function fieldCircle(points:XY[]){
  let twiceArea=0,cx=0,cz=0
  for(let i=0;i<points.length;i++){
    const [x,z]=points[i],[u,v]=points[(i+1)%points.length],a=x*v-z*u
    twiceArea+=a;cx+=(x+u)*a;cz+=(z+v)*a
  }
  if(Math.abs(twiceArea)<.004)throw Error('旧稿地面轮廓没有足够的面积')
  const round=(x:number)=>Math.round(x*1000)/1000+0
  const zone=pt(round(cx/(3*twiceArea)),round(cz/(3*twiceArea)))
  const radius=points.reduce((sum,[x,z])=>sum+Math.hypot(x-zone.x,z-zone.z),0)/points.length
  return {zone,area:round(radius)}
}

/** 独立作品没有相机或落笔帧。生成等比俯视笔迹，避免假设导入时的视口就是原镜头。 */
function topView(points:XY[]):XY[]{
  const xs=points.map(p=>p[0]),zs=points.map(p=>p[1])
  const x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs)
  const extent=Math.max(x1-x0,z1-z0)
  if(extent<1e-8)throw Error('旧稿有重合的轮廓点')
  return points.map(([x,z])=>[.5+.9*(x-(x0+x1)/2)/extent,.5+.9*(z-(z0+z1)/2)/extent])
}

/** 保留来源，不写入原文件。未知格式让宿主继续按一般工程解析。 */
export function importSketch(raw:unknown):{project:Project,notice:string}|undefined{
  let data=raw
  if(typeof raw==='string'){
    try{data=JSON.parse(raw.replace(/^\uFEFF/,''))}catch{return}
  }
  if(!data||typeof data!=='object'||!('format' in data)||
    data.format!=='gesture/work@1'&&data.format!=='gesture/frame-ink@1')return
  const source=typeof raw==='string'?raw:JSON.stringify(data)
  if(source.length>500000)throw Error('旧稿超过 50 万字符，无法完整归档')
  const result=data.format==='gesture/frame-ink@1'?frame.safeParse(data):work.safeParse(data)
  if(!result.success)throw Error('旧稿的工程、轮廓或笔迹资料不完整，请检查原文件。')
  const packet=result.data.format==='gesture/frame-ink@1'?result.data:undefined
  // Zod 在校验时深拷贝工程，以下转换都在副本上执行。
  const {project,contours}=result.data.format==='gesture/frame-ink@1'?result.data.work:result.data
  const notes=new Set(['已导入旧稿，原始 JSON 随工程保留。'])
  const layers=new Map(contours.layers.map(l=>[l.id,l]))
  if(layers.size!==contours.layers.length)throw Error('旧稿的轮廓编号重复')
  if(packet){
    const {nodeId,actorId}=packet.selection
    if(packet.fps!==project.fps||packet.frame/packet.fps>86400)throw Error('旧稿的笔迹帧率或时间无效')
    if(layers.get(nodeId)?.kind!=='prop'||!project.actors.some(a=>a.id===actorId))
      throw Error('旧稿选中的道具或演员不存在')
  }
  const ink=project.ink??[]
  function stroke(points:XY[]){
    if(points.length>128){
      notes.add('过长的笔画已抽样为 128 点。')
      points=Array.from({length:128},(_,i)=>points[Math.round(i*(points.length-1)/127)])
    }
    const clamp=(v:number)=>{
      if(v<0||v>1)notes.add('超出原视口的点已移到画面边缘。')
      return Math.max(0,Math.min(1,v))
    }
    return {points:points.map(([x,y])=>({x:clamp(x),y:clamp(y)}))}
  }
  for(const l of contours.layers){
    const s=project.skills.find(node=>node.id===l.id)
    if(!s)throw Error('旧稿的轮廓没有对应的技能')
    if(l.kind!=='stroke'&&l.outline.length<3)throw Error('旧稿轮廓点不足')
    const part:Ink['part']=l.kind==='field'?'area':l.kind==='prop'?'prop':'path'
    if(l.kind==='field'){
      if(!s.zone){
        const fit=fieldCircle(l.outline)
        s.zone=fit.zone
        s.area=Math.min(8,fit.area)
        if(fit.area>8)notes.add('部分范围已缩至 8 米上限。')
      }
      s.pattern='field';s.target='self';s.showRange??=true
      notes.add('地面多边形按圆形范围近似，边缘命中可能不同。')
      if(l.lift>0&&!project.graph?.edges.some(e=>e.from===s.id&&project.graph?.behaviors?.[e.to]?.kind==='launch'))
        notes.add('旧稿中的击飞缺少对应连线，只保留了原始参数。')
    }else if(l.kind==='prop'){
      if(s.spin===undefined&&l.spin!==0){
        const turns=l.spin/(2*Math.PI)
        if(turns<.1)notes.add('反向或极慢旋转按可用的正向转速近似。')
        s.spin=Math.max(.1,Math.abs(turns))
      }
      s.propScale??=1
      notes.add('道具沿用现有模型，未还原手绘外形。')
    }else notes.add('自由线条保留为路径笔迹，未重建逐点飞行。')
    const index=ink.findIndex(i=>i.skillId===s.id&&i.part===part)
    if(packet&&s.id===packet.selection.nodeId){
      const time=packet.frame/packet.fps
      const [w,h]=packet.camera.cssExtent
      const strokes=[packet.strokes.lassoCss,packet.strokes.outlineCss]
        .map(points=>stroke(points.map(([x,y])=>[x/w,y/h])))
      const scale=projectedScale(packet,s.propScale??1)
      const [min,max]=fields.propScale.limits!
      if(project.locks.some(l=>l.id===s.id&&l.part==='action'))notes.add('已锁定道具的大小保持不变。')
      else if(scale!==undefined&&scale>=min&&scale<=max)s.propScale=scale
      else notes.add('无法按原视角确定道具倍率，已保留原大小。')
      if(index>=0)ink.splice(index,1)
      ink.push({skillId:s.id,part,time,strokes})
      notes.add('已恢复第 '+packet.frame+' 帧的圈选和重画，未切换到旧镜头。')
    }else if(index<0){
      ink.push({skillId:s.id,part,time:0,strokes:[stroke(topView(l.outline))]})
      notes.add('没有录入时刻或镜头的轮廓，以第 0 帧俯视笔迹代替。')
    }
  }
  const restored=projectSchema.safeParse({...project,ink,sketchSource:source})
  if(!restored.success)throw Error('旧稿转换后超出工程可保存的范围')
  return {project:restored.data,notice:[...notes].join('')}
}
