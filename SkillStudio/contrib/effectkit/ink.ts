import {z} from 'zod'
import {emptyFx,identifier,point,type FxPoint} from './document.js'
import {applyFxPlan,type FxOp} from './edit.js'

export interface InkSkill {
  id:string;area:number;release:number;duration:number;propScale?:number;spin?:number;zone?:FxPoint
}
export const inkSchema=z.strictObject({
  format:z.literal('skillstudio/ink@1'),node:identifier,
  center:point,orbit:z.number().min(.15).max(8),direction:z.union([z.literal(-1),z.literal(1)]),
  profile:z.array(point).min(2).max(192)
})
export type FxInk=z.infer<typeof inkSchema>
export const bladeHeight=1.12
const tau=Math.PI*2
const dist=(a:FxPoint,b:FxPoint)=>Math.hypot(a.x-b.x,a.z-b.z)
const p=(x:number,z:number)=>({x,y:0,z})
export function emptyInk(node:string,center:FxPoint):FxInk{
  return inkSchema.parse({format:'skillstudio/ink@1',node,center,orbit:.82,direction:1,
    profile:[[0,0],[.15,-.035],[.18,-.15],[.23,-.05],[.7,-.062],[.96,0],[.7,.062],[.23,.05],[.18,.15],[.15,.035],[0,0]].map(([x,z])=>p(x,z))})
}

/** 宿主在固定机位把地面笔迹反投影到 y=0，局部轮廓投到对象高度。 */
export function measureFxLoop(stroke:readonly FxPoint[]){
  const points=z.array(point).min(6).max(4096).parse(stroke)
  const xs=points.map(v=>v.x),zs=points.map(v=>v.z)
  const center=p((Math.min(...xs)+Math.max(...xs))/2,(Math.min(...zs)+Math.max(...zs))/2)
  const radius=points.map(q=>dist(q,center)).sort((a,b)=>a-b)[Math.floor(points.length/2)]
  let area=0
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length]
    area+=a.x*b.z-a.z*b.x
  }
  if(radius<.08||dist(points[0],points.at(-1)!)>radius*.8||Math.abs(area)<radius*radius*2)
    throw Error('请画一个完整的圈，或切换到重画轮廓')
  return {center,radius,direction:(area>0?1:-1) as 1|-1}
}

export function insideFxLoop(q:FxPoint,loop:readonly FxPoint[]){
  let inside=false
  for(let i=0,j=loop.length-1;i<loop.length;j=i++){
    const a=loop[i],b=loop[j]
    if((a.z>q.z)!==(b.z>q.z)&&q.x<(b.x-a.x)*(q.z-a.z)/(b.z-a.z)+a.x)inside=!inside
  }
  return inside
}

/** 用最远端点建立局部轴，保留实际折线。重画物件只影响轮廓和它自己的倍率。 */
export function fitFxOutline(stroke:readonly FxPoint[]){
  const raw=z.array(point).min(2).max(4096).parse(stroke)
  const points=raw.length>192?Array.from({length:192},(_,i)=>raw[Math.round(i*(raw.length-1)/191)]):raw
  let a=points[0],b=points[1],length=dist(a,b)
  for(const x of points)for(const y of points){
    const size=dist(x,y)
    if(size>length){length=size;a=x;b=y}
  }
  if(length<.03)throw Error('线太短，请再画长一点')
  if(dist(points[0],a)>dist(points[0],b))[a,b]=[b,a]
  const u=(b.x-a.x)/length,v=(b.z-a.z)/length
  return {length,profile:points.map(q=>p(((q.x-a.x)*u+(q.z-a.z)*v)/length,
    ((q.z-a.z)*u-(q.x-a.x)*v)/length))}
}

export type InkMode='field'|'orbit'|'redraw'|'select'|'auto'
export interface FxStrokeRequest {
  skill:InkSkill;ink:FxInk;fps:number;frame:number;selectedId?:string
  mode:InkMode;text:string;stroke:readonly FxPoint[]
  sampled?:readonly FxPoint[]
  /** 无物理标尺的图片只提供轮廓，保留对象的米制长度。 */
  image?:boolean
}
export function reviseFxStroke(req:FxStrokeRequest){
  const {skill,mode,stroke,text,frame,fps}=req
  const ink=inkSchema.parse(req.ink)
  if(ink.node!==skill.id||!Number.isFinite(frame)||!(fps>0))throw Error('笔迹与所选技能或时间不匹配')
  const patch:Partial<Pick<InkSkill,'area'|'release'|'spin'|'propScale'|'zone'>>={}
  let selectedId=req.selectedId
  const moving=!!skill.spin
  if(mode==='select'){
    measureFxLoop(stroke)
    if(!moving||frame<skill.release*fps||frame>=(skill.release+skill.duration)*fps||
       !req.sampled?.some(q=>insideFxLoop(q,stroke)))throw Error('这一帧圈内没有可选轮廓')
    selectedId='outline'
  }else if(stroke.length){
    const shape=mode==='redraw'||mode==='auto'&&selectedId==='outline'
    if(shape){
      if(!moving||selectedId!=='outline')throw Error('请先选中要改的轮廓')
      const next=fitFxOutline(stroke)
      ink.profile=next.profile
      if(!req.image)patch.propScale=next.length
    }else{
      const loop=measureFxLoop(stroke)
      if(mode==='orbit'||mode==='auto'&&moving&&selectedId!=='range'){
        if(!moving)throw Error('当前节点没有旋转轨道')
        ink.orbit=loop.radius;ink.direction=loop.direction;selectedId='orbit'
      }else{
        patch.area=Number(loop.radius.toFixed(3))
        ink.center=patch.zone=p(Number(loop.center.x.toFixed(3)),Number(loop.center.z.toFixed(3)))
        selectedId='range'
      }
    }
  }
  if(text&&!/不要|保留原|别改/.test(text)){
    if(/蓄力|蓄势|等待|太久/.test(text)&&/太久|短|快|太长/.test(text))
      patch.release=Math.max(.25,Math.round(skill.release*.7*20)/20)
    if(moving&&/转|速度/.test(text)&&/加快|快点|快一|太慢/.test(text))
      patch.spin=Math.min(5,Math.round(skill.spin!*15)/10)
    if(selectedId==='outline'&&/大点|大一|放大|长点|更大/.test(text)&&patch.propScale===undefined)
      patch.propScale=(skill.propScale??1)*1.25
  }
  if(patch.propScale!==undefined&&(patch.propScale<.2||patch.propScale>4))throw Error('轮廓长度需要在 0.2 至 4 米之间')
  if(patch.area!==undefined&&patch.area>8)throw Error('范围半径不能超过 8 米')
  return {patch,ink:inkSchema.parse(ink),selectedId}
}

/** 所有时间、范围、倍率均从宿主节点派生。序列化时不存第二份可漂移的判定半径。 */
export function inkFx(skill:InkSkill,ink:FxInk,fps:number){
  if(ink.node!==skill.id)throw Error('错误的节点')
  const start=Math.round(fps*skill.release),life=Math.max(2,Math.round(fps*skill.duration))
  const span=Math.max(2,start+(skill.spin?life:0))
  const operations:FxOp[]=[]
  const ids:string[]=[]
  for(const [kind,id] of [['disc','light'],['ring','range']] as const){
    ids.push(id)
    operations.push({op:'add',kind,params:{anchor:'zone',life:span,motion:'orbit',radius:skill.area,turns:0,
      width:.046,color:'#35eac7',order:kind==='disc'?-2:-1,offset:p(0,0)}})
  }
  if(skill.spin){
    ids.push('orbit','outline')
    operations.push({op:'add',kind:'ring',params:{anchor:'pivot',start,life,motion:'orbit',radius:ink.orbit,
      color:'#989aff',turns:0,width:.014}})
    const scale=skill.propScale??1
    operations.push({op:'add',kind:'trace',params:{anchor:'pivot',start,life,motion:'orbit',radius:ink.orbit,
      turns:ink.direction*skill.spin*life/fps,color:'#ffad42',edge:'#fff1a2',width:.052,
      profile:ink.profile.map(q=>p(q.x*scale,q.z*scale))}})
  }
  const doc=applyFxPlan(emptyFx(fps),{operations,unresolved:[]}).document
  for(const [i,l] of doc.layers.entries()){
    l.id=ids[i]
    const e=doc.emitters[i]
    e.curves.alpha=[{frame:0,value:[.23,.95,.52,1][i],ease:'hold'}]
    for(const k of e.curves.angle)k.ease='linear'
  }
  return doc
}

export function inkAnchors(ink:FxInk,caster:FxPoint,skill?:InkSkill){
  const center=skill?skill.zone??caster:ink.center
  return {zone:{pos:{...center,y:center.y+.018}},pivot:{pos:{...caster,y:caster.y+bladeHeight}}}
}
