import { z } from 'zod'
import {behaviorSchema} from './behavior.js'
import type {Skill,Entity,Point} from './model.js'
import {validateEdges,type GraphEdge} from './graph.js'

export const groups = {
  action:'人物动作', body:'主体造型', trail:'飞行路线', impact:'命中反馈',
  status:'状态效果', casting:'释放规则', stage:'声音与镜头'
}
export type Part=keyof typeof groups
export type Field=Exclude<keyof Skill,'id'|'form'|'animation'|'link'|'look'|'cameraKeys'|'zone'|'melee'|'expression'>
export interface Item {
  group: Part; label:string; options?: Record<string,string>; limits?: [number,number,number,string]
  type?: 'text'|'color'|'boolean'
}
const n=(group:Part,label:string,low:number,high:number,step:number,unit=''):Item=>({group,label,limits:[low,high,step,unit]})
const b=(group:Part,label:string):Item=>({group,label,type:'boolean'})
const sel=(group:Part,label:string,options:Record<string,string>):Item=>({group,label,options})
/** UI、模型约束和文件校验共用字段表。新增参数必须能手动编辑。 */
export const fields:Record<Field,Item>={
  spin:n('action','转速',.1,5,.1,'圈/秒'),propScale:n('action','转动时的道具大小',.2,4,.05,'倍'),showRange:b('casting','提前显示范围'),
  name:{group:'casting',label:'技能名称',type:'text'},
  action:sel('action','表演',{cast:'抬手施法',gather:'聚气',leap:'腾空',sweep:'横扫'}),
  prop:sel('action','手持道具',{none:'空手',staff:'月杖',fan:'羽扇',blade:'幻光刃'}),
  hand:sel('action','释放位置',{left:'左手',right:'右手',center:'双手之间'}),
  power:n('action','发力幅度',.5,1.5,.05,'倍'),
  release:n('action','起势到出手',.25,2.5,.05,'秒'),
  recovery:n('action','收势时间',.25,2,.05,'秒'),
  charge:b('action','蓄力发光'),
  body:b('body','显示主体'),
  shape:sel('body','形态',{wing:'晶翼',crystal:'棱晶',orb:'灵珠',ring:'星环',custom:'自由造型'}),
  color:{group:'body',label:'主色',type:'color'},accent:{group:'body',label:'边缘色',type:'color'},
  size:n('body','主体半径',.08,1.4,.01,'米'),glow:n('body','光晕',0,2,.05,'倍'),
  density:n('body','粒子密度',.2,2,.05,'倍'),
  path:sel('trail','轨迹',{arc:'弧线',line:'直线',home:'追踪',return:'折返',orbit:'环绕'}),
  pattern:sel('trail','释放形态',{flight:'远程飞行',sweep:'近身光弧',field:'脚下法阵'}),
  speed:n('trail','飞行速度',1,26,.25,'米/秒'),
  bend:n('trail','左右弯曲',-4,4,.05,'米'),
  lift:n('trail','向上拱起',0,5,.05,'米'),
  tail:b('trail','显示拖尾'),trail:n('trail','拖尾保留',0,2,.05,'秒'),
  impact:b('impact','绽放效果'),radius:n('impact','接触半径',.05,1.8,.05,'米'),
  area:n('impact','扩散范围',0,8,.1,'米'),
  effect:sel('status','附加状态',{none:'无',freeze:'冰冻',slow:'减速',root:'定身',silence:'沉默',haste:'加速'}),
  duration:n('status','持续时间',.2,12,.1,'秒'),stacks:n('status','触发所需层数',1,12,1,'层'),
  mark:{group:'status',label:'共用印记名',type:'text'},status:b('status','显示状态特效'),
  target:sel('casting','目标',{enemy:'对手',ally:'队友',self:'自己',ground:'地面落点'}),
  sort:sel('casting','选择顺序',{nearest:'最近',farthest:'最远',cluster:'最密集'}),
  range:n('casting','最大距离',1,24,.25,'米'),
  count:n('casting','释放数量',1,32,1,'枚'),interval:n('casting','每枚间隔',0,1,.025,'秒'),
  cooldown:n('casting','冷却时间',0,15,.1,'秒'),
  sound:sel('stage','声音',{glass:'清脆晶音',wind:'风声',pulse:'低频脉冲',off:'静音'}),
  volume:n('stage','音量',0,1,.05),camera:sel('stage','镜头',{still:'保持机位',push:'跟进',shake:'命中震动'})
}
// keys 和 byPart 保留 project@1 的原必填字段。可选项由独立控件编辑。
export const allKeys=Object.keys(fields) as Field[]
export const keys=allKeys.filter(k=>k!=='prop'&&k!=='pattern'&&k!=='spin'&&k!=='propScale'&&k!=='showRange')
export const parts=Object.keys(groups) as Part[]
export const byPart=(part:Part)=>keys.filter(k=>fields[k].group===part)
export function rule(k:Field):z.ZodType {
  const {options,limits,type}=fields[k]
  if(options)return z.enum(Object.keys(options))
  if(limits)return (limits[2]===1?z.int():z.number()).min(limits[0]).max(limits[1])
  if(type==='boolean')return z.boolean()
  if(type==='color')return z.string().regex(/^#[\da-fA-F]{6}$/)
  return z.string().trim().min(k==='name'?1:0).max(42)
}
const id=z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
export const formSchema=z.strictObject({
  symmetry:z.enum(['pair','radial','spiral']),blade:z.enum(['feather','petal','plate','spike']),
  core:z.enum(['sphere','facet','empty']),count:z.int().min(1).max(12),layers:z.int().min(1).max(4),
  width:z.number().min(.05).max(.6),curve:z.number().min(-1).max(1),sweep:z.number().min(-1).max(1),
  spin:z.number().min(-6).max(6),flutter:z.number().min(0).max(6)
})
const motionWindow=z.strictObject({source:id,index:z.int().nonnegative(),start:z.number().nonnegative(),end:z.number().positive().max(600),speed:z.number().min(.25).max(3)}).refine(x=>x.end>x.start)
const link=z.strictObject({next:id,when:z.enum(['contact','finish','miss','active','release']),wait:z.number().min(0).max(15),passive:z.boolean()})
const tint=z.string().regex(/^#[\da-fA-F]{6}$/).optional()
const look=z.strictObject({charge:tint,trail:tint,impact:tint,burst:z.enum(['bloom','wave','spiral','shards']).optional()})
const axis=z.number().min(-150).max(150)
const cameraPoint=z.strictObject({x:axis,y:axis,z:axis})
const cameraKeys=z.array(z.strictObject({at:z.number().min(0).max(14400),eye:cameraPoint,focus:cameraPoint}))
  .max(64).refine(list=>list.every(({at,eye,focus},i)=>(!i||at>list[i-1].at)&&Math.hypot(eye.x-focus.x,eye.z-focus.z)>.001))
export const skillSchema=z.strictObject({id,prop:rule('prop').optional(),pattern:rule('pattern').optional(),
  melee:z.strictObject({kind:z.enum(['basic','heavy','rising','empowered','sweep']),chain:z.number().min(0).max(600)}).optional(),
  expression:z.strictObject({
    amplitude:z.number().min(.4).max(1.8),weight:z.number().min(.4).max(1.8),shade:z.enum(['light','ink']),
    step:z.enum(['auto','stay','left','right']).optional(),stride:z.number().min(.4).max(1.1).optional()
  }).optional(),
  spin:rule('spin').optional(),propScale:rule('propScale').optional(),showRange:rule('showRange').optional(),
  zone:z.strictObject({x:z.number().min(-40).max(40),y:z.literal(0),z:z.number().min(-40).max(40)}).optional(),
  cameraKeys:cameraKeys.optional(),look:look.optional(),form:formSchema.optional(),animation:motionWindow.optional(),
  link:link.optional(),...Object.fromEntries(keys.map(k=>[k,rule(k)]))}) as unknown as z.ZodType<Skill>
export function createSkill(name='新技能',id=crypto.randomUUID() as string):Skill {
  return {id,name,action:'cast',hand:'right',power:1,release:.8,recovery:.9,
    target:'enemy',sort:'nearest',range:12,count:3,interval:.175,path:'arc',bend:.65,lift:.85,
    speed:5,radius:.25,area:.9,effect:'slow',duration:2,stacks:1,
    shape:'wing',color:'#54eaff',accent:'#ffdb84',size:.41,trail:.5,density:1,glow:1,
    charge:true,body:true,tail:true,impact:true,status:true,sound:'glass',volume:.45,camera:'still',
    mark:'',cooldown:.8}
}
const point=z.strictObject({x:z.number().min(-40).max(40),y:z.literal(0),z:z.number().min(-40).max(40)})
const actor=z.strictObject({id:z.int().min(1).max(100000),team:z.int().min(0).max(1),pos:point,velocity:point,
  radius:z.number().min(.05).max(3),height:z.number().min(.1).max(6),immune:z.boolean(),rig:id})
const graphEdge:z.ZodType<GraphEdge>=link.omit({next:true}).extend({
  from:id,to:id,when:z.enum(['start',...link.shape.when.options])
})
const nodePosition=z.strictObject({x:z.number().finite(),y:z.number().finite()})
// 按自有键逐一校验，避免普通对象词典在解析时悄悄丢弃特殊名称的节点。
const positions=z.preprocess(raw=>raw&&typeof raw==='object'&&!Array.isArray(raw)?Object.entries(raw):null,
  z.array(z.tuple([id,nodePosition])).max(16).transform(entries=>Object.fromEntries(entries)))
const graph=z.strictObject({
  edges:z.array(graphEdge).max(16),
  positions:positions.default({}),
  behaviors:z.record(id,behaviorSchema).optional()
})
export const projectSchema=z.strictObject({
    // 默认试放的入口动作 ID。旧工程可省略，调整蓝图位置或段落顺序不改变入口。
    previewEntry:id.optional(),
    slots:z.array(z.strictObject({id,entry:id,name:z.string().trim().min(1).max(32),role:z.enum(['basic','skill','ultimate'])})).max(16).optional(),
    sketchSource:z.string().max(500000).optional(),
    ink:z.array(z.strictObject({skillId:id,part:z.enum(['area','spin','prop','path']),time:z.number().min(0).max(86400),
      strokes:z.array(z.strictObject({points:z.array(z.strictObject({x:z.number().min(0).max(1),y:z.number().min(0).max(1)})).min(1).max(128)})).min(1).max(16)})).max(64).optional(),
  format:z.literal('skillstudio/project@1'),
    soundtrack:z.strictObject({music:z.string().max(480),sfx:z.string().max(480),mix:z.string().max(480),musicOn:z.boolean(),sfxOn:z.boolean()}).optional(),
  graph:graph.optional(),
  motions:z.array(z.strictObject({id,filename:z.string().max(180).regex(/\.(glb|bvh)$/i),data:z.string().max(6000000).regex(/^[a-zA-Z0-9+/]+={0,2}$/)})).max(32).optional(),
  skills:z.array(skillSchema).max(16),actors:z.array(actor).min(1).max(64),
  aim:point,scene:z.enum(['dusk','mist','grove','court']),fps:z.union([z.literal(24),z.literal(30),z.literal(60)]),
  locks:z.array(z.strictObject({id,part:z.enum(parts)})).max(128)
}).superRefine((p,c)=>{
  if(new Set(p.actors.map(a=>a.id)).size!==p.actors.length||new Set(p.skills.map(s=>s.id)).size!==p.skills.length)
    c.addIssue({code:'custom',message:'同一工程的演员或技能编号重复'})
  if(p.locks.some(l=>!p.skills.some(s=>l.id===s.id)))c.addIssue({code:'custom',message:'锁定的技能不存在'})
  if(p.previewEntry!==undefined&&!p.skills.some(s=>s.id===p.previewEntry))
    c.addIssue({code:'custom',path:['previewEntry'],message:'默认试放的入口动作不存在'})
  if(p.slots){
    if(new Set(p.slots.map(s=>s.id)).size!==p.slots.length)c.addIssue({code:'custom',message:'技能栏编号重复'})
    if(p.slots.some(slot=>!p.skills.some(s=>s.id===slot.entry)))c.addIssue({code:'custom',message:'技能栏引用的动作不存在'})
  }
  if(p.skills.some(s=>s.animation&&!p.motions?.some(a=>a.id===s.animation?.source)))c.addIssue({code:'custom',message:'缺少导入动作'})
  if(p.ink?.some(i=>!p.skills.some(s=>s.id===i.skillId)))c.addIssue({code:'custom',message:'笔迹需要关联有效技能'})
  if(p.graph){
    // 空边表也表示图模式。保留旧 link 供往返，不把它并入图或当作生效引用。
    try{validateEdges(p.skills,p.graph.edges)}
    catch(e){c.addIssue({code:'custom',path:['graph','edges'],message:e instanceof Error?e.message:'技能连线无效'})}
    const ids=new Set(p.skills.map(s=>s.id))
    for(const k of Object.keys(p.graph.behaviors??{}))if(!ids.has(k))
      c.addIssue({code:'custom',path:['graph','behaviors',k],message:'行为引用了不存在的技能'})
    for(const k of Object.keys(p.graph.positions))if(!ids.has(k))
      c.addIssue({code:'custom',path:['graph','positions',k],message:'位置引用了不存在的技能'})
  }else if(p.skills.some(s=>s.link&&!p.skills.some(a=>a.id===s.link?.next)))
    c.addIssue({code:'custom',message:'请先解除指向该技能的联动'})
  if((p.motions??[]).reduce((n,a)=>n+a.data.length,0)>7400000)c.addIssue({code:'custom',message:'动作附件过大'})
})
export type Project=z.infer<typeof projectSchema>
export type Character=Project['actors'][number]
export const pt=(x:number,z:number):Point & {y:0}=>({x,y:0,z})
export function actorAt(id:number,rig:string,team:number,x:number,z:number):Character {
  return {id,team,rig,pos:pt(x,z),velocity:pt(0,0),radius:.4,height:1.7,immune:false}
}
export function emptyProject(rigs:string[]=['astral','ranger','ember']):Project {
  const rig=(i:number)=>rigs[i%rigs.length]
  return {format:'skillstudio/project@1',skills:[],locks:[],fps:30,scene:'court',aim:pt(2.5,0),
    actors:[actorAt(1,rig(0),0,-3.1,0),actorAt(2,rig(1),1,1.8,.85),actorAt(3,rig(2),1,3.55,-1.55)]}
}
export type Changes=Partial<Omit<Skill,'id'>>
export function isLocalPattern(s:Pick<Skill,'pattern'>){
  return s.pattern==='sweep'||s.pattern==='field'
}
/** 切换形态时的配套参数。近身两种形态之间切换保留手调范围。 */
export function patternDefaults(s:Skill,pattern:NonNullable<Skill['pattern']>):Changes{
  if(pattern!=='flight')return {pattern,path:'line',target:'self',area:isLocalPattern(s)?s.area:2.6}
  if(!isLocalPattern(s))return {pattern}
  return {pattern,area:.9,path:s.effect==='haste'?'orbit':'line',target:s.effect==='haste'?'self':'enemy'}
}
function expressionChanged(k:string,a:Partial<Skill>,b:Partial<Skill>){
  const x=a.expression,y=b.expression
  return k==='action'&&((x?.amplitude??1)!==(y?.amplitude??1)||(x?.weight??1)!==(y?.weight??1)||
    (x?.step??'auto')!==(y?.step??'auto')||(x?.stride??1)!==(y?.stride??1))||
    k==='body'&&(x?.shade??'light')!==(y?.shade??'light')
}
export function modify(p:Project,id:string,values:Changes):Project{
  const source=p.skills.find(s=>s.id===id)
  if(!source)throw Error('没有选中的技能')
  for(const k of Object.keys(values) as (keyof Changes)[]){
    if(k==='zone'){
      if(p.locks.some(l=>l.id===id&&l.part==='impact'))throw Error('作用范围已锁定')
      continue
    }
    if(k==='cameraKeys'){
      if(p.locks.some(l=>l.id===id&&l.part==='stage'))throw Error('声音与镜头已锁定')
      continue
    }
    if(k==='look'){
      for(const key of ['charge','trail','impact','burst'] as const){
        const part=key==='charge'?'action':key==='trail'?'trail':'impact'
        if(values.look?.[key]!==source.look?.[key]&&p.locks.some(l=>l.id===id&&l.part===part))
          throw Error(groups[part]+'已锁定')
      }
      continue
    }
    if(k==='link'){
      if(p.locks.some(l=>l.id===id&&l.part==='casting'))throw Error('释放规则已锁定')
      continue
    }
    if(k==='expression'){
      for(const part of ['action','body'] as const)if(expressionChanged(part,source,values)&&p.locks.some(l=>l.id===id&&l.part===part))
        throw Error(groups[part]+'已锁定')
      continue
    }
    if(k==='animation'||k==='melee'){
      if(p.locks.some(l=>l.id===id&&l.part==='action'))throw Error('人物动作已锁定')
      continue
    }
    if(k==='form'){
      if(p.locks.some(l=>l.id===id&&l.part==='body'))throw Error('主体造型已锁定')
      continue
    }
    if(!allKeys.includes(k))throw Error('修改中包含未知参数')
    if(values[k]!==source[k]&&p.locks.some(l=>l.id===id&&l.part===fields[k].group))
      throw Error(groups[fields[k].group]+'已锁定。请先解锁或只修改其他部分。')
  }
  const next=skillSchema.parse({...source,...values})
  if(next.melee&&(next.pattern!=='sweep'||next.action!=='sweep'||next.spin)){
    if(p.locks.some(l=>l.id===id&&l.part==='action'))throw Error('人物动作已锁定')
    delete next.melee
  }
  return {...p,skills:p.skills.map(s=>s===source?next:s)}
}
export const changes=(a:Skill,b:Skill)=>allKeys.filter(k=>a[k]!==b[k]||
  k==='area'&&JSON.stringify(a.zone)!==JSON.stringify(b.zone)||
  k==='shape'&&JSON.stringify(a.form)!==JSON.stringify(b.form)||
  k==='action'&&(expressionChanged('action',a,b)||JSON.stringify(a.animation)!==JSON.stringify(b.animation)||JSON.stringify(a.melee)!==JSON.stringify(b.melee))||
  k==='color'&&expressionChanged('body',a,b)||
  k==='camera'&&JSON.stringify(a.cameraKeys)!==JSON.stringify(b.cameraKeys)||
  k==='target'&&JSON.stringify(a.link)!==JSON.stringify(b.link)||
  (k==='charge'||k==='trail'||k==='impact')&&a.look?.[k]!==b.look?.[k]||
  k==='impact'&&a.look?.burst!==b.look?.burst)
export function actionDuration(s:Skill){
  if(s.animation)return Math.max(s.release,(s.animation.end-s.animation.start)/s.animation.speed)
  const hold=s.spin&&s.action==='sweep'?s.duration:['cast','gather'].includes(s.action)?(s.count-1)*s.interval:0
  return s.release+hold+s.recovery
}
/** last 是末枚行程上界，实际接触帧一律读运行时 contacts。
 * origin 与实体快照均取首发帧。旧宿主省略挂点时，以身高范围保守估计。 */
export function timeline(s:Skill,entities:Entity[],aim:Point,origin?:Point){
  if(isLocalPattern(s)){
    const last=s.release+(s.count-1)*s.interval
    if(s.melee){
      const end=Math.max(actionDuration(s),last+Math.max(.66,s.trail,s.effect==='none'?0:s.duration))+.14
      return {last,span:Math.ceil((end-1e-9)*10)/10}
    }
    const end=Math.max(actionDuration(s),last+Math.max(1.2,s.duration))+.35
    return {last,span:Math.ceil(end*10)/10}
  }
  const caster=entities[0],p=caster.pos,delay=s.interval*(s.count-1)
  const inRange=(a:Entity)=>Math.hypot(a.pos.x-p.x,a.pos.z-p.z)<=s.range
  const pool=entities.slice(1).filter(a=>(s.target==='ally')===(caster.team===a.team)&&inRange(a))
  const offset=origin?Math.hypot(origin.x-p.x,origin.z-p.z):caster.height*.7
  const height=(y:number)=>origin?Math.abs(origin.y-y):Math.abs(p.y-y)+caster.height*1.5
  let flight=0
  if(s.target==='self')flight=s.path==='orbit'?s.duration:0
  else{
    const ground=s.target==='ground'||!pool.length
    const distances=(ground?[undefined]:pool).map(a=>{
      const goal=a?.pos??aim
      const drift=delay*(Math.hypot(caster.velocity.x,caster.velocity.z)+1.5*Math.hypot(a?.velocity.x??0,a?.velocity.z??0))
      const x=goal.x-p.x,z=goal.z-p.z,planar=Math.hypot(x,z)
      const factor=planar>s.range?s.range/planar:1
      const dx=origin&&drift===0?Math.hypot(p.x+x*factor-origin.x,p.z+z*factor-origin.z):Math.min(s.range,planar+drift)+offset
      const dy=height(goal.y+(a?.height??0)*.55)+delay*(Math.abs(caster.velocity.y)+1.5*Math.abs(a?.velocity.y??0))
      const d=Math.hypot(dx,dy)
      return a&&s.path==='home'?Math.max(s.range,d):d
    })
    flight=Math.min(120,Math.max(...distances)/s.speed*(s.path==='return'?2:1))
  }
  const last=s.release+delay+flight
  const expiry=s.effect==='none'?0:s.duration
  const span=Math.max(actionDuration(s),last+Math.max(1.2,s.trail,s.target==='self'?0:expiry),s.release+delay+expiry)+.35
  return {last,span:Math.ceil(span*10)/10}
}
/** A draft is a transaction. Cancel never replaces the accepted document. */
export class Session {
  private back:Project[]=[]
  private forward:Project[]=[]
  private base:Project
  private candidate?:Project
  revision=0
  constructor(p:Project){this.base=projectSchema.parse(p)}
  get current(){return this.candidate??this.base}
  get accepted(){return this.base}
  get pending(){return !!this.candidate}
  get canUndo(){return this.back.length>0}
  get canRedo(){return this.forward.length>0}
  propose(p:Project,revision=this.revision){
    if(revision!==this.revision)throw Error('刚才又做了修改，已忽略旧的生成结果')
    this.candidate=projectSchema.parse(p)
    this.revision++
  }
  cancel(){this.candidate=undefined;this.revision++}
  accept(){
    if(!this.candidate)return
    this.back.push(this.base);if(this.back.length>64)this.back.shift()
    this.forward=[];this.base=this.candidate;this.cancel()
  }
  undo(){
    if(this.pending)throw Error('请先确认或放弃预览')
    const prev=this.back.pop();if(prev){this.forward.push(this.base);this.base=prev;this.revision++}
  }
  redo(){
    if(this.pending)throw Error('请先确认或放弃预览')
    const next=this.forward.pop();if(next){this.back.push(this.base);this.base=next;this.revision++}
  }
}
