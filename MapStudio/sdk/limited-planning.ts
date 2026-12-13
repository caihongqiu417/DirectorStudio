import {z} from 'zod'
import type {Task,Provider} from './planner.js'
import type {Instructions} from './instructions.js'
import {buildingSchema,surfaceIds} from './model.js'
import {surfaces} from './library.js'
import {walker} from './compiler.js'
import {wallDepth,hasDoorFrame} from './structure.js'
import {bearingPoint} from './compass.js'
import {floorCount,readBuildingBrief,sourceWords} from './building-brief.js'
import {quotedMaterial} from './material-terms.js'

/** Many providers can skip optional properties in a constrained JSON response,
 * even while their summary mentions those properties. In the model transport
 * only, an unchanged value can be represented explicitly by null. The public
 * sky action stays a sparse patch. Unknown fields still fail the SDK schema. */
function explicitFields(input:Task,verb:string,fields?:string[]){
  const variant=(input.schema.properties as any).actions.items.oneOf.find((v:any)=>v.properties.action.const===verb)
  if(!variant||fields?.some(k=>!variant.properties[k]))return (raw:unknown)=>raw
  const keys=fields??Object.keys(variant.properties).filter(k=>k!=='action')
  for(const key of keys)variant.properties[key]={anyOf:[{type:'null'},variant.properties[key]]}
  variant.required=[...new Set([...variant.required,...keys])]
  return (raw:unknown)=>{
    if(!raw||typeof raw!=='object'||!('actions' in raw)||!Array.isArray(raw.actions))return raw
    return {...raw,actions:raw.actions.map(a=>a?.action!==verb?a:
      Object.fromEntries(Object.entries(a).filter(([k,v])=>v!==null||!keys.includes(k))))}
  }
}

export function explicitWeather(input:Task){
  input.messages.push({role:'user',content:'逐项填写 sky。没有要求修改的字段必须写 null。时间、季节、雾和表面湿润各自独立。明确干燥、无雾、无风才用数值 0。'})
  return explicitFields(input,'sky')
}

export function explicitPlanting(input:Task,edit:boolean){
  return explicitFields(input,edit?'edit':'plant',['abundance','clump'])
}

// A request can specify an axis and a half-plane without naming any waypoints.
// Ask for that relation independently of the model list and construction verbs.
const travel=z.enum(['北到南','南到北','东到西','西到东','未知'])
/** A leading ordered bearing is already a complete typed value. Do not
 * infer it from unordered compass pairs, negations or multiple directions. */
function directed(request:string){
  const m=/^\s*(?:从|自)?([东西南北])[^东西南北，。；、,不非]*?(?:到|往|向|至)([东西南北])/u.exec(request)
  if(!m||/[东西南北]/u.test(request.slice(m[0].length)))return
  const dir=travel.safeParse(m[1]+'到'+m[2])
  if(dir.success)return dir.data
}
export function bindHeading(input:Task,request:string):Constraint|undefined{
  const axis=directed(request)
  if(!axis)return
  const action=(input.schema.properties as any).actions.items.oneOf.find((a:any)=>a.properties.action.const==='parallel')
  if(!action)return
  action.properties.axis.enum=[axis]
  const note='并排道路从'+axis[0]+'向'+axis[2]+'。'
  return {note,verify(plan){
    if(plan.actions.some(a=>a.action!=='parallel'||a.axis!==axis))throw Error(note)
  }}
}
// Separate inferred clearance from an author's explicit structural choices.
// Only one common brief can constrain every new building in a request.
const envelope=z.strictObject({
  evidence:z.string().max(48),
  load:z.string().max(32),length:z.number().nonnegative(),
  scope:z.enum(['只建一栋','其他']),
  extra:z.string().max(48),
  space:z.enum(['不适用','普通开间','大跨高门']),
  frame:z.enum(['未指定',...buildingSchema.shape.frame.unwrap().options]),
  wall:z.enum(['未指定',...surfaceIds]),
  dimensions:z.string().max(48),
})
const crossing=z.strictObject({
  route:z.enum(['直路','弯路','多条','连接物件','其他']),
  quote:z.string().max(32),
  side:z.enum(['东','西','南','北','中心','未知']),
  travel,
  objects:z.enum(['无','同类路旁建筑','其他']),
  count:z.number().int().min(0).max(256),
})
// Separate observations keep a material choice from implying how many
// openings an exterior has. A side of the map is not a travel endpoint.
const links=z.strictObject({
  doorway:z.string().max(48),
  entry:z.enum(['前后相通','只开正门','封闭','未指定']),
  bend:z.string().max(48),
})
const roadFacts=z.strictObject({
  bearing:z.string().max(48),direction:z.enum([...travel.options,'东西双向','南北双向']),
  paving:z.string().max(48),surface:z.enum(['未指定',...surfaceIds]),
})
const measured=envelope.extend({floors:floorCount.optional()})
const observed=crossing.extend({building:measured.optional(),links:links.optional(),road:roadFacts.optional()})
async function readPaving(request:string,provider:Provider,signal:AbortSignal){
  // Keep display names in the model task and stable IDs in the plan. Bound
  // the dynamic vocabulary even on a multi-page natural language request.
  const words=[...new Set(['',...sourceWords(request)])]
  if(words.length>128)return
  const source=z.strictObject({quote:z.enum(words),material:z.enum(['未指定',...Object.values(surfaces)])})
  const result=await provider({limit:100,schema:z.toJSONSchema(source,{target:'draft-7'}),messages:[
    {role:'system',content:'只看要求新铺的道路。quote 选原文中指明路面材料的词，material 选最接近的路面材料。忽略建筑、地形、路宽和方向。没有指定路面时 quote 留空，material 填未指定。'},
    {role:'user',content:request},
  ]},signal)
  signal.throwIfAborted()
  const {quote}=source.parse(result.plan)
  const surface=quotedMaterial(quote)
  if(quote&&surface)return {paving:quote,surface}
}
export async function clarifyCrossing(raw:unknown,request:string,provider:Provider,signal:AbortSignal){
  const info=await checkRelations(raw,request,provider,signal)
  signal.throwIfAborted()
  const b=info.building
  if(!info.links)return info
  if(info.quote.trim()&&request.includes(info.quote)&&['直路','弯路','连接物件'].includes(info.route)){
    const axis=directed(info.quote)
    if(axis)info.travel=axis
    if(!info.road){
      const finish=await readPaving(request,provider,signal)
      info.road={bearing:info.quote,direction:axis??'未知',paving:'',surface:'未指定',...finish}
    }
    if(axis)info.road.direction=axis
  }
  if(!b||b.space==='不适用'||!b.evidence.trim()||!request.includes(b.evidence))return info
  const facts=await readBuildingBrief(request,provider,signal,b.evidence)
  if(!facts)return {...info,building:undefined}
  b.floors=facts.floors
  if(facts.wall)b.wall=facts.wall
  if(b.frame==='未指定'&&facts.storage)b.space='大跨高门'
  if(facts.only&&!info.quote.trim()&&!info.count&&!b.extra.trim()&&['直路','其他'].includes(info.route)){
    info.route='其他'
    b.scope='只建一栋'
  }
  return info
}
// A single observation can be internally inconsistent, e.g. it quotes a
// passage but selects a wall that cannot have an opening. Re-read only the
// disputed relationships before restricting any construction grammar.
const relation=z.strictObject({
  door:links.shape.entry,
  curve:z.string().max(48),
  use:z.enum(['进门道路','路旁一栋','其他']),
  extra:z.string().max(48),
})
export async function checkRelations(raw:unknown,request:string,provider:Provider,signal:AbortSignal){
  const info=observed.extend({building:envelope.optional()}).parse(raw) as z.infer<typeof observed>
  const b=info.building,rel=info.links
  if(!rel)return info
  const seen=(quote:string)=>!!quote.trim()&&request.includes(quote)
  const uncertain=seen(rel.doorway)&&rel.entry==='未指定'
  const bend=info.route==='弯路'&&!seen(rel.bend)
  if(!uncertain&&!bend)return info
  const answer=await provider({limit:240,schema:z.toJSONSchema(bend?relation.extend({road:roadFacts}):relation,{target:'draft-7'}),messages:[
    {role:'system',content:'核对道路和建筑的关系，只看用户原话。door 表示楼房的开门方式，能够从一扇门进、另一扇门出选前后相通。curve 抄录要求道路转弯的词语。use 表示道路通到一座房子的门口、只在路旁放一栋楼、其他情况。extra 抄录除了道路和楼房以外还要放置的物件，找不到的摘录填空字符串。'},
    {role:'user',content:request+(uncertain?'\n请单独解释开门原话「'+rel.doorway+'」。':'')+
      (bend?'\n另请摘录弯路的行进方向原话 bearing 和路面材料原话 paving。direction 按起点到终点填，横穿但没有先后时选双向，未知不要猜。没有指定则摘录留空。surface 材料对照 '+Object.entries(surfaces).map(([k,v])=>v+'='+k).join('，'):'')},
  ]},signal)
  signal.throwIfAborted()
  const review=relation.extend({road:roadFacts.optional()}).parse(answer.plan)
  if(bend&&review.road){
    const {bearing,paving}=review.road
    info.road={...review.road,direction:seen(bearing)?directed(bearing)??review.road.direction:'未知',
      surface:seen(paving)?quotedMaterial(paving)??'未指定':'未指定'}
  }
  if(uncertain)rel.entry=review.door
  if(bend&&seen(review.curve))rel.bend=review.curve
  if(b&&seen(b.evidence)){
    if(seen(review.extra)&&!b.evidence.includes(review.extra))b.extra=review.extra
    if(review.use==='进门道路'&&seen(rel.doorway))info.route='连接物件'
    if(review.use==='路旁一栋'&&!b.extra&&info.route==='弯路'){
      info.count=1
      info.objects='同类路旁建筑'
    }
  }
  return info
}
export function surveyCrossing(request:string):Task{
  return {limit:380,schema:z.toJSONSchema(crossing.extend({building:envelope,links}),{target:'draft-7'}),messages:[
    {role:'system',content:`读用户原话。travel 只取原文“从哪里到哪里”的行进方向，side 是整条路所在的半区。没有指定填未知。沿南北方向的路位于东侧、西侧或中心，沿东西方向的路位于北侧、南侧或中心。起点和所在半区是两个独立概念。
route 选择道路形状。从一边通向相反方向、没有转弯描述的单条道路归为直路。有转弯、途经点、闭环的归为弯路。通到门口或某个具体物件的归为连接物件。其他情况和没有道路填其他。
objects 填除道路以外还要添加的物件类别。没有填无。只在路旁建同一类建筑填同类路旁建筑。多种物体或其他布局填其他。count 填用户要求在路边建几栋建筑，没有或未知填0。
quote 抄录表示行进方向的一段连续原文，不包含路面、地点或其他物件。没有写空字符串。travel 按 quote 的先后顺序写起点到终点，行进方向和半区不能平行。
另读新建筑的用途，与道路方向无关。building.evidence 抄录用户对这一类新建筑的简短连续原话。没有新建建筑、要求多种不同建筑，填空字符串，space 选不适用。
再回答谁要从门口进来。building.load 摘录用户原话中需要开进去、搬入或陈列的最大车辆或设备，length 估计该物体全长有几米。没有提到具体对象时 load 填空字符串，length 写 0。
building.scope 仅创建一栋建筑时选只建一栋，其余选其他。extra 只摘录除道路和这一组建筑之外还要新建的其他物件原话，没有则填空字符串。建筑用途、使用者都不是额外要添加的物件。
space 由建筑内部要容纳和进出的对象推断。要装卸、存放成批货物、容纳车辆或大设备，或需要室内大面积无柱净空，选大跨高门。以人在小房间内生活、休息或办公为主，选普通开间。依据使用方式判断，不按建筑所在环境猜测。
frame 和 wall 只记录用户明确要求的构造、外墙，不要推断，没说填未指定。结构 timber木构、beam框架、portal门式大跨、glass玻璃、arch石拱、colonnade柱廊、ruin残垣。平顶是屋顶形状，不能决定墙材和结构。外墙材料 ${Object.entries(surfaces).map(([k,v])=>v+'='+k).join('，')}。
dimensions 仅摘录明确指定的建筑尺寸原文，没有填空字符串。栋数、层数、路宽不是建筑尺寸。
墙体材料不能说明建筑破损。只有明确残破的墙体才选 ruin，只有没有完整外墙的柱列才选 colonnade。links.doorway 抄录关于建筑开门或通行的连续原话，由此填写 entry。没有明确开门要求则填空字符串和未指定。links.bend 仅抄录要求道路弯曲的原话，没有则填空字符串。`},
    {role:'user',content:request},
  ]}
}
type Constraint={note:string,verify:(plan:Instructions)=>void}
function bindEnvelope(input:Task,b:z.infer<typeof measured>,standalone:boolean,request:string,rel?:z.infer<typeof links>):Constraint|undefined{
  const actions=(input.schema as any).properties.actions
  const build=actions.items.oneOf.find((v:any)=>v.properties.action.const==='build')
  if(!build)return
  const access=rel?.doorway.trim()&&request.includes(rel.doorway)?rel.entry:'未指定'
  const entry=access==='前后相通'?'through':access==='只开正门'?'front':access==='封闭'?'closed':undefined
  const framed=entry==='through'||entry==='front'
  const specified=b.frame!=='未指定'&&(!framed||hasDoorFrame(b.frame))?b.frame:undefined
  const frame=specified??(b.space==='大跨高门'?'portal':undefined)
  const wall=b.wall!=='未指定'?b.wall:undefined
  const high=frame==='portal'
  const design=high&&(!b.dimensions.trim()||!request.includes(b.dimensions))
  const alone=standalone&&b.scope==='只建一栋'
  const load=design&&b.load.trim()&&request.includes(b.load)&&b.length>0
  // With no authored dimensions, budget for passing on foot at both ends.
  // A two-way aisle accommodates two standard walker diameters. Both wall
  // centre lines consume half the wall depth each. This is a planning goal,
  // not an assertion about the real length or the turning radius of a load.
  const aisle=4*walker.radius
  const target=load?Math.ceil(b.length+2*aisle+wallDepth):0
  if(!frame&&!wall&&!entry&&!standalone&&!b.floors)return
  if(standalone)actions.items.oneOf=[build]
  if(alone){
    actions.minItems=actions.maxItems=1
    delete build.properties.count
  }
  if(frame)build.properties.frame={type:'string',enum:[frame]}
  else if(framed)build.properties.frame={type:'string',enum:buildingSchema.shape.frame.unwrap().options.filter(hasDoorFrame)}
  const allowedEntry=entry??(frame&&!hasDoorFrame(frame)?'closed':undefined)
  if(allowedEntry)build.properties.entry={type:'string',enum:[allowedEntry]}
  if(wall)build.properties.wall={type:'string',enum:[wall]}
  if(b.floors)build.properties.floors={type:'integer',enum:[b.floors]}
  if(high)build.required=[...new Set([...build.required,'floorHeight','trim','tiles'])]
  const frameName={portal:'宽门高窗',timber:'木构',beam:'框架',glass:'玻璃结构',colonnade:'柱廊',arch:'石拱',ruin:'残墙'}
  const facts=[frame?'采用'+frameName[frame]:'',wall?'外墙用'+surfaces[wall]:'',b.floors?'共'+b.floors+'层':'',entry?access:'',standalone?(alone?'只建一栋':'只建房屋'):''].filter(Boolean)
  const note='「'+b.evidence+'」'+facts.join('，')+'。'+(load?'暂按「'+b.load+'」长约 '+b.length+' 米估算，两端各留 '+aisle.toFixed(2)+' 米供两人错身，请核对实际长度。':'')
  input.messages.push({role:'user',content:note+(alone?'只写一个 build，不要新增任何其他物件。':'新建筑用 build。')+(frame?'frame='+frame+'。':'')+(wall?'wall='+wall+'。':'')+
    (high?'明确给出面宽 width、进深 depth、单层高度 floorHeight、梁柱 trim、屋面 tiles。优先用户明确的尺寸和用材；其余梁柱和屋面推荐 metal，外墙用耐用板材或砌体。'+
      (design?'根据实际用途估算，面宽建议 7 米以上、层高建议 4.8 米以上，进深容纳要进入的物件。':'沿用原文尺寸。')+
      (load?'连同墙和两端人行空间，建筑进深 depth 建议 '+target+' 米或更大，必须开门。':''):'')+
    '新物件的 name 用简短中文，保留用户指定的原名。重复建造会自动编号，组名不用编号。'})
  return {note,verify(plan){
    const buildings=plan.actions.filter(a=>a.action==='build')
    if(!buildings.length)throw Error('缺少新建筑。'+note)
    if(standalone&&buildings.length!==plan.actions.length)throw Error('这次只建房屋，不要添加其他物件。')
    if(alone&&(plan.actions.length!==1||(buildings[0].count??1)!==1))throw Error('只建一栋。')
    for(const a of buildings){
      if(allowedEntry&&(a.entry??'closed')!==allowedEntry||framed&&!hasDoorFrame(a.frame))throw Error('开门方式与建筑构造不符。'+note)
      if(frame&&a.frame!==frame||wall&&a.wall!==wall)throw Error('结构或墙面与要求不符。'+note)
      if(b.floors&&a.floors!==b.floors)throw Error('楼层数与要求不符。'+note)
      if(high&&(!a.floorHeight||!a.trim||!a.tiles))throw Error('宽门高窗需明确层高、梁柱和屋面材质。')
      if(load&&(!a.entry||a.entry==='closed'||a.depth*(a.scale??1)<b.length+2*aisle+wallDepth*(a.scale??1)))
        throw Error('请开门并为物件两端留出通道，建议进深 '+target+' 米。'+note)
    }
  }}
}
export function bindCrossing(input:Task,raw:unknown,request:string):Constraint|undefined{
  // Accept responses from earlier providers without the new optional survey.
  const {building,links:rel,...line}=observed.parse(raw)
  const applicable=building&&building.space!=='不适用'&&building.evidence.trim()&&request.includes(building.evidence)
  // Corroborate a group count with its layout. "Other" alone is ambiguous.
  const noExtras=applicable&&!building.extra.trim()
  const grouped=noExtras&&line.objects==='其他'&&line.count>0
  const bent=line.route==='弯路'&&rel?.bend.trim()&&request.includes(rel.bend)
  const road=bent?bindBend(input,!!noExtras&&line.objects==='同类路旁建筑'&&line.count===1,line.road):bindRoute(input,grouped?{...line,objects:'同类路旁建筑'}:line,request)
  // A guessed travel direction without a source quote is not a road binding.
  const single=noExtras&&building.scope==='只建一栋'&&line.route==='直路'&&!line.quote.trim()&&!line.count
  const shell=applicable?bindEnvelope(input,building,!!noExtras&&(line.route==='其他'||!!single),request,rel):undefined
  const constraints=[road,shell].filter((v):v is Constraint=>!!v)
  const finish=line.road
  if(!bent&&finish&&finish.surface!=='未指定'&&finish.paving.trim()&&request.includes(finish.paving)){
    const surface=finish.surface
    const list=(input.schema.properties as any).actions.items.oneOf
    for(const a of list){
      if(!['straight','approach','path'].includes(a.properties.action.const))continue
      if(a.properties.action.const==='path'&&line.objects==='其他'&&building?.extra)continue
      a.properties.surface={type:'string',enum:[surface]}
      a.required=[...new Set([...a.required,'surface'])]
    }
    const note='路面用'+surfaces[surface]+'。'
    constraints.push({note,verify(plan){
      if(!plan.actions.some(a=>(a.action==='straight'||a.action==='approach'||a.action==='path'&&a.use==='road')&&a.surface===surface))
        throw Error(note)
    }})
  }
  if(!constraints.length)return
  return {note:constraints.map(c=>c.note).join(''),verify(plan){for(const c of constraints)c.verify(plan)}}
}
function bindBend(input:Task,along:boolean,brief?:z.infer<typeof roadFacts>):Constraint{
  const actions=(input.schema as any).properties.actions
  if(along){
    actions.minItems=actions.maxItems=2
    actions.items.oneOf=actions.items.oneOf.filter((a:any)=>['build','path'].includes(a.properties.action.const))
    const house=actions.items.oneOf.find((a:any)=>a.properties.action.const==='build')
    delete house.properties.at
    delete house.properties.count
    house.required=[...new Set([...house.required.filter((k:string)=>k!=='at'),'along'])]
  }
  const path=actions.items.oneOf.find((a:any)=>a.properties.action.const==='path')
  if(path?.properties.points)path.properties.points.minItems=3
  const surface=brief?.surface!=='未指定'?brief?.surface:undefined
  const travel=brief?.direction!=='未知'?brief?.direction:undefined
  if(surface){
    path.properties.surface={type:'string',enum:[surface]}
    path.required=[...new Set([...path.required,'surface'])]
  }
  const note='道路要转弯，中途至少有一点偏离起终点连线。'+(travel?'道路方向为'+travel+'。':'')+
    (surface?'路面用'+surfaces[surface]+'。':'')+(along?'路边只建一栋楼。':'')
  input.messages.push({role:'user',content:note+'用一个 path 表达弯路。points 的首尾用指定的中文方位，中间用偏离直线的途经点。不要重复放置已用 build 创建的建筑。'})
  return {note,verify(plan){
    for(const a of plan.actions){
      if(a.action!=='path'||a.use!=='road'||!a.points)continue
      if(along&&!(plan.actions.length===2&&plan.actions.some(x=>x.action==='build'&&x.along===a.name&&(x.count??1)===1)))
        throw Error('只建一栋，沿路摆放并引用路名。')
      const pts=a.points.map(p=>typeof p==='string'?bearingPoint(p,50):[p[0]-50,p[1]-50])
      if(surface&&a.surface!==surface)throw Error(note)
      if(travel){
        const axis=travel[0]==='东'||travel[0]==='西'?0:1
        const sign=travel[0]==='东'||travel[0]==='南'?1:-1
        const first=pts[0][axis],last=pts.at(-1)![axis]
        if(first*last>=0||!travel.endsWith('双向')&&first*sign<=0)throw Error('起点和终点应在指定方向的两侧。'+note)
      }
      const [u,v]=pts[0]
      // Test non-collinearity without assuming axis, start, or a map scale.
      const other=pts.find(([x,z])=>x!==u||z!==v)
      if(other&&pts.some(([x,z])=>Math.abs((x-u)*(other[1]-v)-(z-v)*(other[0]-u))>1e-6))return
    }
    throw Error(note)
  }}
}
function bindRoute(input:Task,line:z.infer<typeof crossing>,request:string){
  const {route,objects,travel,count,quote}=line
  if(route!=='直路'||travel==='未知')return
  if(!quote.trim()||!request.includes(quote))return
  const from=travel[0]
  const vertical=from==='北'||from==='南'
  const single=objects==='无'
  const row=objects==='同类路旁建筑'&&count>0
  const lateral=line.side==='中心'||line.side!=='未知'&&vertical!==(line.side==='北'||line.side==='南')
  if(!lateral&&!row)return
  const side=lateral?line.side:'中心'
  const actions=(input.schema as any).properties.actions
  const allow=new Set(single?['straight']:row?['straight','build']:['straight','build','place','light','shape','scatter'])
  actions.items.oneOf=actions.items.oneOf.filter((a:any)=>allow.has(a.properties.action.const))
  if(single)actions.maxItems=1
  if(row){
    // One row is one build verb, then layout expands it along the named road.
    actions.minItems=actions.maxItems=2
    const building=actions.items.oneOf.find((a:any)=>a.properties.action.const==='build')
    delete building.properties.at
    building.properties.count={type:'integer',enum:[count]}
    building.required=[...new Set([...building.required.filter((k:string)=>k!=='at'),'along','count'])]
  }
  const strip=actions.items.oneOf.find((a:any)=>a.properties.action.const==='straight')
  strip.properties.from={type:'string',enum:[from]}
  strip.properties.side={type:'string',enum:[side]}
  const note='道路从'+from+'侧出发，沿'+(side==='中心'?'中线':side+'侧')+'贯穿地图。'
  input.messages.push({role:'user',content:note+'用一个 straight 表达这条路。'+(single?'只有一条道路，结束。':row?'再用一个 build，along 指向路名，count 填 '+count+'。':'路旁物件用 along 指向这条路。')})
  return {note,verify(plan:Instructions){
    const roads=plan.actions.filter(a=>a.action==='straight')
    if(roads.length!==1||roads[0].from!==from||roads[0].side!==side||plan.actions.some(a=>!allow.has(a.action)))
      throw Error('直路与指定的位置或条数不符。'+note)
    if(row&&!plan.actions.some(a=>a.action==='build'&&a.count===count&&a.along===roads[0].name&&a.at===undefined&&plan.actions.length===2))
      throw Error('请只用一个 build 沿这条路建造 '+count+' 栋，along 填路名。')
  }}
}
