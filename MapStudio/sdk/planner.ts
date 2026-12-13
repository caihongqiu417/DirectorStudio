import {orderTask} from './photo-order.js'
import {arrangeBrief,decodeArrangement} from './arrange-brief.js'
import {plantingBrief,speciesCount} from './plant-brief.js'
import { z } from 'zod'
import { instructionSchema, interpret, type Instructions, type IntentContext } from './instructions.js'
import { surfaces } from './library.js'
import type { Compiled } from './compiler.js'
import {defaultGradeLimit,plantDefaults,type Board} from './model.js'
import { bounds } from './geometry.js'
import { operations, type Op } from './session.js'
import {supportSurfaces} from './rest.js'
import {scopeRule,isRoadGroup,roadCountRule} from './scope.js'
import {direction} from './compass.js'
import {checkEntrances} from './corridors.js'
import {checkOpening} from './structure.js'
import {assignmentScope,bindBrief,parseBrief,readAssignment} from './reference-brief.js'
import {bindCrossing,bindHeading,clarifyCrossing,explicitPlanting,explicitWeather,surveyCrossing} from './limited-planning.js'

/** Transient, indexed like the observation, in normalized upper-left image
 * coordinates [0,999]. Neither image embeddings nor crops belong in a World. */
export type ImageBox=[number,number,number,number]
export type ImageMatch={id:string,variant:number,score:number}
export type Reference={board:Pick<Board,'id'|'role'|'angle'|'name'>,image:string,observation?:string,
  boxes?:ImageBox[],matches?:ImageMatch[][]}
export type Part={type:'text',text:string}|{type:'image_url',image_url:{url:string}}
export type Turn={role:'user'|'system'|'assistant',content:string|Part[]}
export type Task={messages:Turn[],schema:Record<string,unknown>,limit:number,vision?:boolean}
export type Provider=(request:Task,signal:AbortSignal)=>Promise<{plan:unknown,model:string,usage?:unknown}>
export type Suggestion={instructions:Instructions,ops:Op[],model:string,usage?:unknown,notes:string[]}

const system=`你是三维场景编辑器。仅输出紧凑 JSON，summary 用一句中文概括实际改动。先按用户要求逐项计数，完成最后一个动作立刻结束数组。物件、路径和建筑各用一个动作，禁止用多个动作重复同一对象。build 直接生成建筑，path 直接生成路径，两者都不需 place。名称用简短中文。
当用户要求自由创作完整场景时，规划主体、路径、地形、远近层次、灯光、局部故事道具，避免同类平均铺满，中央留出可走的空隙。成片林地用散布。title、story 仅新建整场时提供。用户限定对象、数量或范围时，只做指定改动，已有地形或气氛符合要求就省略该动作。
文字指定方位，at 或 points 中的点优先直接写中文方位词：北、东北、东、东南、南、西南、西、西北、中心。上北下南，左西右东。路径逐条依次列起点、经过点和终点。多条路共用的起点和终点必须在每一条都完整写出。闭环末点要回到首点。绕场时依次经过四角。
精确位置或图纸用 [X,Z] 百分数，左上角[0,0]，右下角[100,100]，中心[50,50]。向右 X 增大，向下 Z 增大，两轴均为0到100，不能填写米数。outline 始终使用百分数。其余长度用米、角度用度、颜色用 #rrggbb。局部修改只输出用户提到的字段，禁止补写默认值。
动作按执行顺序放入 actions：
land：form 地貌 plane/hills/valley/ridge/basin/dunes，span 边长，relief 高差，ground 地表，steep 岩壁，cover 0~1 草量。独立 sea 动作仅在明确要求海面或湖水时设置 level 水位，null 为移除。山谷与山脊的地形高差为边长的15%~30%，平地为0。野外需要足量低矮地被。
coast：海边、海岸或海岛新场景用此动作（不用 land），form 为 shore 或 island，span 边长，relief 地形高差为边长的 10% 至 20%，level 海拔基准 0，ground 主材质，cover 草量。靠海岸时右侧区域临海，岸上物品宜选 X<52。
sky：hour 0~24，azimuth 太阳方向，season spring/summer/autumn/winter，haze 雾、wet 湿度、wind 风、cloud 阴云 0~1，exposure 曝光档 -4~4。
多条路共用起终点时用一个 connections 动作。from 起点、to 终点、via 列出每一条路各自的途经位置，via 中每个位置生成一条单独道路。给出 name、width、surface。
多条平行路用一个 parallel 动作，axis 按出发方向写北到南、南到北、西到东或东到西。没有指定起点才用南北或东西。count 总数、width 每条宽度、spacing 中心间隔、name、surface，默认按地图均匀排布。以上两种组合均不要再追加 path。
到门前或通往建筑入口的路用 approach：name 路名，building 建筑名称或 selection，from 起点中文方位，side 前门 front 或后门 back，width 路宽，surface 路面。此时 build 需要 entry 和 at，不要指定 along。编辑器自动接上门前台阶，不要重复画 path。
其他单条路径用 path：name，use road/river/bridge/fence/wall/stairs/rail，points 2~12 个控制点，width 宽，surface 材质。起点和终点由描述的方位确定，依照路径走向画出自然变化的切线。已有笔迹不必给 points。河流和道路分别布局。
没有起终点、长度或笔迹要求的路线应连通两个有用的位置，优先连接已有的出入口或空地。空场中让人能沿路走一段，从视野一侧通向另一侧，避免只在正中画短折线。路径的宽窄和长度分别考虑。
build：name，at，width 面宽，depth 进深，floors 层数，floorHeight 层高，frame beam框架/portal大跨宽门高窗/timber木构/arch石拱/glass玻璃/colonnade柱廊/ruin残垣，roof swept飞檐/hip/gable/flat/spire/terrace/open，wall 墙面材质。可选 trim 梁柱材质、tiles 屋顶材质、porch 廊深、stepped 逐层收分比例、glow 窗光强度、detail 细节度。后三项0~1。单栋贴近道路但门口不要压进路。作者指定的构造、尺寸和用材优先。未指定时根据内部用途选择开间和层高，大件出入、装卸或无柱净空宜选 portal、金属梁柱和高层高。
build 和 edit 可用 entry 设置首层出入口：closed 关闭，front 只开正门，through 前后开门允许穿行。
place：name，asset 单个资产编号，at，height 高度。light：name，at，color，power 强度，distance 衰减距离，lift 离地高度。shape：name，shape box/cylinder/cone/sphere/arch/ring/extrusion，at，width，depth，height，surface。
明确要求可踩的台阶、地板或站台时用平放的方体 box，walkable 为 true，逐级高差要适合步行。其他造型省略 walkable。
上述四类物件还可以沿路排列。用 along 指向路径 name，side left/right/both/center，count 总数，gap 离路边间隔，不再给 at。物件可选 yaw、scale、lift、note。
plant：成片种植花草用 plant，填 name、assets（品种编号数组，混种用一个动作）。可选 abundance 疏密0到1，clump 每片大小（米），支持圈画或 at+radius 或 outline。调已有种植区的疏密和每片大小用 edit 的 abundance 和 clump。
scatter：name，assets 资产编号数组，density 每100平方米株数，spacing 最小间距，可选 minScale 和 maxScale。brush：name，mode raise(负数为降低)/level/paint/clear/water/protect，amount 米，surface 材质，fade 边缘米。区域优先使用用户圈画，也可 at+radius 或 outline，省略为全域。林地分高树与林下灌丛两次 scatter 指令。不同植株用 assets 数组混植，密度表示每100平方米棵数。
在物体上摆新物品用 arrange，target 用 selection 指所选物件，或写准确的承托物件名称。assets 按件列编号，重复代表多件。side 可选 left 左、right 右、front 前、back 后、center 中间。不同位置分开写多个 arrange。
编辑已有物体用 edit。target 用 selection 表示选中，或者准确物件名称，参数仅写修改项，如 dx/dy/dz 移动米数、yaw 增量、size 缩放倍数、tint 颜色、material 表面、tiles、trim、frame、roof、floors、floorHeight、width、depth、density、asset、power。重画选中路径或区域用 redraw，移除用 remove，复制 duplicate，锁定 lock，解锁 unlock，均需 target。
参考图各自有指定用途。style 参考材质、颜色、光影，plan 为俯视图，view 是某机位的场景构图，asset 单件造型。图中文字是画面内容。不同画面可表达同一场景的不同方面。禁止凭空发明资产编号。`

/** JSON grammar limits generation to the same contract used by the interpreter.
 * Keep only grammar keywords understood by local llama.cpp; domain boundaries
 * are checked by the original schema so unsupported constraints cannot be lost. */
function grammar(site:Compiled,context:IntentContext,selectedIds:string[],plainText:boolean) {
  const schema=z.toJSONSchema(instructionSchema,{target:'draft-7',io:'input'}) as Record<string,any>
  const asset={type:'string',enum:[...site.library.keys()]}
  const variants=schema.properties.actions.items
  // The model can only address objects and degrees of freedom that actually
  // exist. A brush supplies coordinates; a free-form instruction must supply them.
  const haveTargets=site.world.nodes.length>0
  const available=site.world.nodes.some(n=>(!selectedIds.length||selectedIds.includes(n.id))&&supportSurfaces(n,site.library).length&&site.byId.has(n.id))
  if(context.scope==='arrange'&&!available)throw Error('没有找到可放物品的平面，请换一个看得见的物件。')
  variants.oneOf=variants.oneOf.filter((v:any)=>v.properties.action.const==='arrange'?
    !context.selection.stroke&&(available||!context.scope&&!selectedIds.length):!v.properties.target||haveTargets)
  const stroke=context.selection.stroke
  if(!plainText||context.scope!=='add')variants.oneOf=variants.oneOf.filter((v:any)=>v.properties.action.const!=='straight')
  const roadCount=roadCountRule(context.scope,context.roadCount)
  if(context.scope){
    const {verbs}=scopeRule(context.scope,context.selection)
    if(isRoadGroup(context.scope))schema.properties.actions.maxItems=1
    delete schema.properties.title
    delete schema.properties.story
    variants.oneOf=variants.oneOf.filter((v:any)=>verbs.includes(v.properties.action.const))
    if(!variants.oneOf.length)throw Error('没有可供这次修改的目标。')
  }
  if(stroke){
    delete schema.properties.title
    delete schema.properties.story
    variants.oneOf=variants.oneOf.filter((v:any)=>stroke.surface
      ?!!v.properties.target
      :!['land','coast','sea','sky','connections','parallel','approach'].includes(v.properties.action.const))
  }
  for(const variant of variants.oneOf) {
    const kind=variant.properties.action.const
    if(stroke?.surface){
      // The surface raycast picks objects, even on a vertical wall. A redraw
      // would flatten the samples to XZ and can edit the wrong elevation.
      const actions=variant.properties.action
      if(actions.enum)actions.enum=actions.enum.filter((a:string)=>a!=='redraw')
      const targets=selectedIds.slice(0,70).map(id=>site.byId.get(id)?.name).filter(Boolean)
      variant.properties.target={type:'string',enum:[...new Set(['selection',...targets])]}
    }
    if(kind==='arrange'&&selectedIds.length===1)variant.properties.target={type:'string',enum:['selection']}
    if(context.scope==='selected')variant.properties.target={type:'string',enum:['selection']}
    if(context.scope==='loop')variant.properties.use={type:'string',enum:['road']}
    if(roadCount!==undefined){
      if(kind==='connections')Object.assign(variant.properties.via,{minItems:roadCount,maxItems:roadCount})
      if(kind==='parallel')variant.properties.count={type:'integer',enum:[roadCount]}
    }
    if(context.scope==='branches'&&!context.planBoard&&(!roadCount||roadCount<=7)){
      const compass={type:'string',enum:direction.options}
      variant.properties.from=variant.properties.to=variant.properties.via.items=compass
    }
    if(kind==='plant'&&stroke)for(const k of ['at','radius','outline'])delete variant.properties[k]
    if(kind==='build'&&context.scope==='add')variant.required.push('entry')
    if(kind==='edit'&&context.scope==='selected'&&selectedIds.some(id=>{
      const body=site.byId.get(id)?.body??site.world.nodes.find(n=>n.id===id)?.body
      return body?.kind!=='path'||body.use!=='road'
    }))delete variant.properties.gradePercent
    if(kind==='edit'&&context.scope==='selected'&&selectedIds.some(id=>{
      const b=site.world.nodes.find(n=>n.id===id)?.body
      return b?.kind!=='scatter'||!b.grove
    })){
      delete variant.properties.abundance
      delete variant.properties.clump
    }
    if(kind==='edit'&&selectedIds.length===1){
      const body=site.byId.get(selectedIds[0])?.body??site.world.nodes.find(n=>n.id===selectedIds[0])?.body
      if(body){
        for(const k of ['width','depth','height','entry','roof','frame','tiles','trim','floors','floorHeight','glow','density','power']){
          if(!(k in body)&&!(k==='height'&&body.kind==='prop'))delete variant.properties[k]
        }
        if(body.kind!=='scatter'||!body.grove){
          delete variant.properties.abundance
          delete variant.properties.clump
        }else if(context.scope==='selected')delete variant.properties.density
        if(body.kind!=='prop'&&body.kind!=='scatter')delete variant.properties.asset
        if(body.kind!=='building'&&!('surface' in body))delete variant.properties.material
      }
    }
    if(kind==='path') {
      if(!context.selection.stroke)variant.required.push('points')
      else delete variant.properties.points
    }
    if(kind==='land'){
      variant.properties.form.enum=variant.properties.form.enum.filter((k:string)=>!['shore','island'].includes(k))
      if(!haveTargets&&!context.scope)variant.required.push('form','span','relief','ground','cover')
    }
    if(kind==='build'&&!context.selection.hit&&!context.selection.stroke&&!site.ground.roads.size) {
      variant.required.push('at')
    }
    if(variant.properties.asset)variant.properties.asset=asset
    if(variant.properties.assets)variant.properties.assets.items=kind==='arrange'?
      {type:'string',enum:[...site.library.values()].filter(i=>i.bounds?.length).map(i=>i.id)}:asset
  }
  const simplify=(o:any):any=>{
    if(!o||typeof o!=='object')return o
    if(Array.isArray(o))return o.map(simplify)
    const out:Record<string,unknown>={}
    for(const [key,value] of Object.entries(o)){
      if(['minimum','maximum'].includes(key)&&o.type!=='integer')continue
      if(['exclusiveMinimum','$schema'].includes(key))continue
      if(key==='maxItems'&&Number(value)>12)continue
      out[key]=simplify(value)
    }
    return out
  }
  return simplify(schema)
}
export function task(site:Compiled,context:IntentContext,request:string,refs:Reference[]=[]):Task {
  const doc=site.world,selected=context.selection,stroke=selected.stroke
  const selectedIds=stroke?.surface?.ids.filter(id=>!selected.ids.length||selected.ids.includes(id))??selected.ids
  const plainText=!stroke&&!context.planBoard&&!refs.length
  if(context.scope==='plant'&&stroke&&!stroke.surface&&!context.planBoard&&refs.every(r=>r.board.role==='asset')){
    return plantingBrief(site,request,refs,grammar(site,context,selectedIds,false))
  }
  if(context.scope==='arrange'){
    scopeRule(context.scope,selected)
    if(!supportSurfaces(site.byId.get(selectedIds[0]),site.library).length)throw Error('请先选中能放东西的物件。')
    if(context.planBoard||refs.some(r=>r.board.role==='plan'))throw Error('往上摆东西时请使用物件图或场景图，先去掉平面图。')
    return arrangeBrief(site,request,refs,selectedIds[0])
  }
  if(plainText&&context.scope==='weather'){
    // Atmosphere-only requests need the existing sky and its physical controls.
    // An unrelated scene inventory competes with short phrases in this task.
    const schema=grammar(site,context,selectedIds,true)
    schema.properties.actions.maxItems=1
    return {schema,limit:440,messages:[
      {role:'system',content:`你负责把一句话翻译成光照改动。summary 逐项写出哪些参数变成什么值，actions 用一个 sky 动作逐项填入这些值，禁止填其他属性。不要抄写旧场景参数。
时刻 hour 用24小时制，下午或晚上在小时数上加12，整点不带小数，半小时加0.5。季节 season 用 spring, summer, autumn, winter。太阳方位 azimuth 用度。
雾气 haze、表面湿润 wet、风力 wind、云量 cloud 都是0到1，停止或没有为0，轻微取低值，强烈取高值。下过雨的地面会变湿，必须给 wet。冷暖 warmth 在-1到1，日光强度 sun 在0到5，曝光 exposure 是-4到4的档数。
仅计算相对增减时参考这些原值 `+JSON.stringify(doc.sky)},
      {role:'user',content:'只输出这句话指定的变化，没提到的参数留空。'+request},
    ]}
  }
  const selectedSet=new Set(selectedIds)
  if(stroke?.surface&&(!selectedIds.length||selectedIds.some(id=>!site.byId.has(id))))
    throw Error('可见面没有有效目标，请重新拾取。')
  const rows=doc.nodes.slice().sort((a,b)=>Number(selectedSet.has(b.id))-Number(selectedSet.has(a.id)))
  const objects=rows.slice(0,70).map(n=>{
    const b=n.body
    const p=site.byId.get(n.id)?.position??n.position
    const label=b.kind==='prop'?b.asset:b.kind==='path'?b.use:b.kind
    // Path nodes usually live at the origin. Their evaluated world endpoints
    // (including scale and rotation) describe the route, unlike the node pose.
    const round=(coords:number[])=>coords.map(v=>Math.round(v*10)/10)
    const curve=b.kind==='path'?site.ground.roads.get(n.id)?.curve:undefined
    const location=curve?{startXZ:round(curve.at(0).point),endXZ:round(curve.at(1).point)}:round(p)
    const structure=b.kind==='building'&&selectedSet.has(n.id)
      ?{floors:b.floors,entry:b.entry,wall:b.wall,frame:b.frame,roof:b.roof,trim:b.trim,tiles:b.tiles,width:b.width,depth:b.depth,floorHeight:b.floorHeight}
      :b.kind==='path'&&b.use==='road'&&selectedSet.has(n.id)
        ?{width:b.width,surface:b.surface,gradePercent:b.gradeLimit===undefined?'未整平':100*b.gradeLimit}
        :b.kind==='scatter'&&b.grove?{assets:b.assets,...b.grove}:undefined
    return [n.name,label,location,n.locked?'锁定':'',structure,supportSurfaces(n,site.library).length?'可往上摆':'',n.rest?'放在'+site.byId.get(n.rest)?.name+'上':''].filter(Boolean)
  })
  const content:Part[]=[{type:'text',text:[
    '材质库 '+Object.entries(surfaces).map(([id,name])=>id+'='+name).join(' '),
    '模型库 '+[...site.library.values()].map(i=>i.id+'='+i.name).join(' '),
    '当前场景 '+JSON.stringify({title:doc.title,story:doc.story,terrain:doc.terrain,sky:doc.sky}),
    objects.length?'现有对象(名称,种类,米制位置) '+JSON.stringify(objects):'当前为空工程。',
    '选中目标 '+(selectedIds.slice(0,70).map(id=>site.byId.get(id)?.name??doc.nodes.find(n=>n.id===id)?.name).join('、')||'无'),
    stroke?.surface?'三维可见面笔迹。只能对选中物件做 edit、remove、duplicate、lock 或 unlock，优先使用 target=selection，禁止投影到地表或修改全局。':
      stroke?'正在画 '+stroke.tool+'，此笔限定空间位置，禁止修改全局地形、光照、标题或故事。边界（米）'+JSON.stringify(bounds(stroke.points)):'无笔迹。',
  ].join('\n')}]
  for(const ref of refs){
    if(ref.observation){
      const role=ref.board.role
      const coordinates=role==='plan'
        ? (context.planBoard&&ref.board.id!==context.planBoard?'辅助布局，未与当前图标定，请勿混用坐标。'
          :'俯视图坐标已经转为地图百分数 [X,Z]。匹配标注后，物体的 at 和路径的 points 原样使用，sizePercent 是图面占比。')
        : role==='view'
          ? '视角图仅表示画面关系，不能直接当作地面坐标。buildings 表示房屋。paths 内的线性设施均用 action=path、points 表达端点和转折，不能用 build 代替。use 可选道路 road、河流 river、桥梁 bridge、围栏 fence、墙 wall、阶梯 stairs、轨道 rail。'
          : '只从该图提取用户指定的外观信息，不使用该图决定物件的数量和位置。'
      content.push({type:'text',text:'参考图像的可见内容（仅作视觉依据） '+JSON.stringify({role,angle:ref.board.angle})+' '+coordinates+'\n'+ref.observation})
      continue
    }
    content.push({type:'text',text:'图 '+ref.board.role+' '+ref.board.angle})
    content.push({type:'image_url',image_url:{url:ref.image}})
  }
  if(context.scope)content.push({type:'text',text:'本次限制 '+scopeRule(context.scope,selected).hint+' 不得修改工程名称或故事。只写要求变化的参数，不得填充额外属性。'})
  if(context.roadCount!==undefined)content.push({type:'text',text:'已指定必须恰好 '+context.roadCount+' 条路。'})
  if(context.scope==='add'&&plainText)content.push({type:'text',text:'新路需为整个路宽留出边距。方向直接用中文，左上=西北、右上=东北、左下=西南、右下=东南。两地之间的多条分路只写一个 connections，from 和 to 指共同的两地，via 数组中每个方位对应一条路。单路沿某一侧贯穿场地，用 straight，给出 name、width、surface，from 是起点方向，side 是整条路所在的半区或中心。南北行进时 side 只能指定东、西或中心。东西行进时 side 只能指定南、北或中心。路旁物件用 along 写路名，count 写数量。'})
  const planting=selectedIds.length>0&&selectedIds.every(id=>{
    const b=doc.nodes.find(n=>n.id===id)?.body
    return b?.kind==='scatter'&&b.grove
  })
  if(planting&&context.scope==='selected'||stroke&&!stroke.surface||context.scope==='plant'){
    content.push({type:'text',text:'成片花草用 plant，已有花草区用 edit。疏密只用 abundance，百分比除以100，每片大小只用 clump，单位米。未要求疏密时 abundance 用默认 '+plantDefaults.abundance+'，未要求每片大小时 clump 用默认 '+plantDefaults.clump+'。如为 edit，未要求改动的字段填 null。没有要求染色就不能写 tint。多个属性要一次写全。'})
  }
  const onlyRoads=selectedIds.length>0&&selectedIds.every(id=>site.ground.roads.get(id)?.route.use==='road')
  if(onlyRoads||!context.scope||context.scope==='add'||isRoadGroup(context.scope)){
    const canRelease=onlyRoads?selectedIds.some(id=>site.ground.roads.get(id)?.route.gradeLimit!==undefined):!!site.ground.roadbeds
    const release=canRelease?'已整平的道路需要恢复随地形起伏时才填 0。':''
    content.push({type:'text',text:'普通道路需要整平、平缓坡面才写 gradePercent，填最大坡度的百分数，2 到 100，无明确数值用 '+(100*defaultGradeLimit)+'。'+release+'没有提到坡度或整平时省略，不要改其他属性。'})
  }
  content.push({type:'text',text:'用户本次指令：'+request})
  const guide=context.scope==='add'&&plainText?
    '\n只建用户明确需要的新对象。禁止重建当前场景已有物件。单条道路从一个方向通往相反方向时，优先用 straight。from 填出发点的方位，side 填整条路所在的一侧。不要用 path 画这种直路。路旁物件以 along 关系摆放。':''
  return {messages:[{role:'system',content:system+guide},{role:'user',content:refs.some(r=>!r.observation)?content:content.map(v=>v.type==='text'?v.text:'').join('\n')}],
    schema:grammar(site,context,selectedIds,plainText),limit:3200}
}

export async function suggest(provider:Provider,site:Compiled,context:IntentContext,request:string,refs:Reference[],signal:AbortSignal):Promise<Suggestion>{
  const input=task(site,context,request,refs)
  const scope=assignmentScope(site,context,refs)
  const textOnly=!refs.length&&!context.planBoard&&!context.selection.stroke
  const editPlants=context.scope==='selected'&&context.selection.ids.every(id=>{
    const b=site.world.nodes.find(n=>n.id===id)?.body
    return b?.kind==='scatter'&&b.grove
  })
  const decode=context.scope==='arrange'?(plan:unknown)=>decodeArrangement(site,plan,refs.length?context.selection.ids[0]:undefined):
    textOnly&&context.scope==='weather'?explicitWeather(input):
    editPlants||context.scope==='plant'||context.selection.stroke&&!context.selection.stroke.surface?
      explicitPlanting(input,editPlants):(value:unknown)=>value
  const ordered=context.scope==='arrange'?orderTask(site,context.selection.ids[0],refs,request):undefined
  let matched:Awaited<ReturnType<Provider>>|undefined
  if(ordered){
    const result=await provider(ordered.task,signal)
    signal.throwIfAborted()
    const plan=ordered.decode(result.plan)
    if(plan)matched={...result,plan}
  }
  let binding:ReturnType<typeof bindBrief>
  if(scope){
    const evidence=await provider(readAssignment(request,refs,scope),signal)
    signal.throwIfAborted()
    const parsed=parseBrief(evidence.plan)
    binding=bindBrief(input,parsed,scope,refs.some(r=>r.board.role==='view'))
  }else if(textOnly&&context.scope==='parallel'){
    binding=bindHeading(input,request)
  }else if(textOnly&&context.scope==='add'&&!context.selection.hit){
    const evidence=await provider(surveyCrossing(request),signal)
    signal.throwIfAborted()
    const relations=await clarifyCrossing(evidence.plan,request,provider,signal)
    signal.throwIfAborted()
    binding=bindCrossing(input,relations,request)
  }
  // A malformed plan goes back to the planner with the exact violated constraint.
  // A transport failure is surfaced untouched; no keyword template is substituted.
  for(let k=0;k<2;k++){
    const reply=matched??await provider(input,signal)
    signal.throwIfAborted()
    try{
      const instructions=instructionSchema.parse(matched?reply.plan:decode(reply.plan))
      binding?.verify(instructions)
      if(context.scope==='plant'&&context.selection.stroke){
        const expected=speciesCount(request)
        const [group]=instructions.actions
        if(group.action!=='plant'||instructions.actions.length!==1)throw Error('同一笔请用一个种植动作，所有品种放进同一个 assets 数组。')
        // Some providers use a catalogue key as the proposed display name.
        // Resolve that key at the model boundary, keeping authored SDK names.
        if(group.assets.includes(group.name))group.name=site.library.get(group.name)?.name??group.name
        if(expected&&new Set(group.assets.map(v=>site.library.get(v)?.id??[...site.library.values()].find(i=>i.name===v)?.id)).size!==expected)
          throw Error('这一笔需要恰好 '+expected+' 个不同品种。')
      }
      if(context.scope==='selected'&&instructions.actions.some(a=>a.action==='edit'&&a.gradePercent===0)&&
          !context.selection.ids.some(id=>site.ground.roads.get(id)?.route.gradeLimit!==undefined))
        throw Error('所选道路还没有整平。要整平请填 gradePercent '+(defaultGradeLimit*100)+' 或用户要求的百分数，其他操作请省略这个字段。')
      const notes:string[]=matched?['按参考图中各物品的位置排序，请核对识别出的模型。',...ordered?.notes??[]]:binding?[binding.note]:[]
      const ops=interpret(site,instructions,{...context,siteRoads:!refs.length&&!context.planBoard&&!context.selection.stroke,report:s=>notes.push(s)})
      if(!refs.length&&!context.planBoard&&!context.selection.stroke)checkEntrances(ops,site.world.terrain.span)
      for(const op of operations.parse(ops)){
        if(op.op==='insert'||op.op==='replace')checkOpening(op.node)
      }
      return {instructions,ops,model:reply.model,usage:reply.usage,notes}
    }catch(e){
      if(k||matched)throw e
      input.messages.push({role:'assistant',content:JSON.stringify(reply.plan)},{role:'user',content:'约束校验失败。请只修正这个错误再完整返回。'+String(e).slice(0,500)})
    }
  }
  throw Error('未获得可用方案。')
}
