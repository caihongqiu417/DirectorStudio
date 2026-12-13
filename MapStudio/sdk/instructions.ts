import { z } from 'zod'
import { bodySchema, buildingSchema, groveSchema, lightSchema, nodeSchema, patchSchema, pathSchema, shapeSchema, skySchema, surface, terrainSchema, type Node, type World, type XZ, type XYZ } from './model.js'
import { bounds, clamp, circle, dist, hash, horizontal, lerp, rect, rng, routeCurve, v3, worldXZ, polygonArea } from './geometry.js'
import { duplicateGroup,localMotion,placeBatches,type Batch } from './composition.js'
import { compile,type Compiled, removeNodes, separate } from './compiler.js'
import { relocate } from './relocate.js'
import {releaseDoor,reconcileEntrances} from './entrances.js'
import {finishLayout,type Approach,type Pending} from './site-plan.js'
import {direction,bearingPoint,routeExtent,type Direction} from './compass.js'
import {expandRoutes,roadAudit} from './corridors.js'
import { type Selection, outline, matchStroke, planPoint } from './selection.js'
import { type Op } from './session.js'
import {checkScope,roadCountRule,type AuthorScope} from './scope.js'
import { planting } from './planting.js'
import { type Item } from './library.js'

/** Public, high-level authoring language. Map coordinates are percentages of the
 * square or calibrated plan; sizes, displacements and spacing are always metres.
 * Convert here and only here. World nodes never store screen coordinates. */
const num=z.number()
// Authoring actions speak percentages, path data stores the rise/run ratio.
const gradePercent=num.min(2).max(100).optional()
const text=z.string().max(112)
const percent=z.number().min(0).max(100)
const uv=z.tuple([percent,percent])
const growth={abundance:groveSchema.shape.abundance.unwrap().optional(),clump:groveSchema.shape.clump.unwrap().optional()}
const waypoint=z.union([direction,uv])
const extent=z.object({at:uv.optional(),radius:num.positive().optional(),outline:z.array(uv).min(3).optional()})
const layout=z.object({
  at:waypoint.optional(), along:text.optional(), side:z.enum(['left','right','both','center']).optional(),
  gap:num.nonnegative().optional(), count:z.number().int().min(1).max(256).optional(),
  yaw:num.optional(), lift:num.optional(), scale:num.positive().optional(),
})
const base=z.object({name:text.min(1),note:text.optional()})
const geo=terrainSchema.shape,sky=skySchema.shape,bld=buildingSchema.shape
export const actionSchema=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('land'),form:geo.form.unwrap().optional(),
    span:geo.span.unwrap().optional(),relief:geo.relief.unwrap().optional(),ground:surface.optional(),
    steep:surface.optional(),high:surface.optional(),cover:geo.cover.unwrap().optional(),
    bearing:num.optional()}),
  // A coast has a datum and non-flat relief as a single authoring unit.
  z.strictObject({action:z.literal('coast'),form:z.enum(['shore','island']),span:geo.span.unwrap(),
    relief:z.number().int().min(1).max(500),level:num,ground:surface,cover:geo.cover.unwrap().optional(),
    steep:surface.optional(),high:surface.optional(),bearing:num.optional()}),
  z.strictObject({action:z.literal('sea'),level:num.nullable()}),
  z.strictObject({action:z.literal('sky'),hour:sky.hour.unwrap().optional(),azimuth:num.optional(),
    season:sky.season.unwrap().optional(),haze:sky.haze.unwrap().optional(),
    wet:sky.wet.unwrap().optional(),wind:sky.wind.unwrap().optional(),cloud:sky.cloud.unwrap().optional(),
    exposure:sky.exposure.unwrap().optional(),warmth:sky.warmth.unwrap().optional(),sun:sky.sun.unwrap().optional()}),
  z.strictObject({action:z.literal('approach'),name:text.min(1),building:text.min(1),from:waypoint,
    side:z.enum(['front','back']).optional(),width:num.positive(),surface:surface.optional(),gradePercent}),
  z.strictObject({action:z.literal('straight'),name:text.min(1),from:z.enum(['北','南','东','西']),
    side:z.enum(['东','西','北','南','中心']),width:num.positive(),surface:surface.optional(),gradePercent}),
  z.strictObject({action:z.literal('connections'),name:text.min(1),from:waypoint,to:waypoint,
    via:z.array(waypoint).min(2).max(32),width:num.positive(),surface:surface.optional(),gradePercent}),
  z.strictObject({action:z.literal('parallel'),name:text.min(1),axis:z.enum(['北到南','南到北','西到东','东到西','南北','东西']),
    count:z.number().int().min(2).max(32),width:num.positive(),spacing:num.positive().optional(),surface:surface.optional(),gradePercent}),
  z.strictObject({action:z.literal('path'),...base.shape,use:pathSchema.shape.use.unwrap(),points:z.array(waypoint).min(2).max(80).optional(),
    width:num.positive(),surface:surface.optional(),height:num.optional(),border:z.boolean().optional(),gradePercent}),
  z.strictObject({action:z.literal('build'),...base.shape,...layout.shape,width:num.positive(),depth:num.positive(),
    floors:bld.floors.unwrap(),floorHeight:bld.floorHeight.unwrap().optional(),
    frame:bld.frame.unwrap(),roof:bld.roof.unwrap(),entry:bld.entry.unwrap().optional(),
    wall:surface,trim:surface.optional(),tiles:surface.optional(),porch:num.optional(),glow:num.optional(),stepped:num.optional(),detail:num.optional()}),
  z.strictObject({action:z.literal('arrange'),target:text.min(1),assets:z.array(text.min(1)).min(1).max(16),
    variants:z.array(z.number().int().nonnegative()).min(1).max(16).optional(),
    side:z.enum(['any','left','right','front','back','center','row']).optional()}),
  z.strictObject({action:z.literal('place'),...base.shape,...layout.shape,asset:text,height:num.positive().optional()}),
  z.strictObject({action:z.literal('plant'),...base.shape,...extent.shape,assets:z.array(text).min(1).max(16),...growth}),
  z.strictObject({action:z.literal('scatter'),...base.shape,...extent.shape,
    assets:z.array(text).min(1).max(16),density:num.positive(),spacing:num.positive(),
    minScale:num.optional(),maxScale:num.optional(),maxSlope:num.optional(),avoidRoads:z.boolean().optional()}),
  z.strictObject({action:z.literal('brush'),...base.shape,...extent.shape,mode:patchSchema.shape.mode.unwrap(),
    amount:num.optional(),surface:surface.optional(),fade:num.optional()}),
  z.strictObject({action:z.literal('shape'),...base.shape,...layout.shape,shape:shapeSchema.shape.shape.unwrap(),
    width:num.positive(),height:num.positive(),depth:num.positive(),surface:surface,walkable:z.boolean().optional()}),
  z.strictObject({action:z.literal('light'),...base.shape,...layout.shape,color:text,power:num.positive(),distance:num.positive()}),
  z.strictObject({action:z.literal('edit'),target:text,...growth,rename:text.optional(),dx:num.optional(),dy:num.optional(),dz:num.optional(),
    yaw:num.optional(),size:num.positive().optional(),tint:text.optional(),material:surface.optional(),
    roof:bld.roof.unwrap().optional(),entry:bld.entry.unwrap().optional(),tiles:surface.optional(),frame:bld.frame.unwrap().optional(),
    floorHeight:bld.floorHeight.unwrap().optional(),trim:surface.optional(),depth:bld.depth.unwrap().optional(),
    floors:bld.floors.unwrap().optional(),asset:text.optional(),width:num.positive().optional(),
    density:num.positive().optional(),height:num.optional(),glow:num.optional(),power:num.optional(),visible:z.boolean().optional(),gradePercent:num.min(0).max(100).optional()}),
  z.strictObject({action:z.enum(['remove','duplicate','lock','unlock','redraw']),target:text}),
])
export const instructionSchema=z.strictObject({
  summary:z.string().min(1).max(480),title:text.optional(),story:z.string().max(1024).optional(),
  actions:z.array(actionSchema).min(1).max(128)
})
export type Action=z.infer<typeof actionSchema>
export type Instructions=z.infer<typeof instructionSchema>
export type IntentContext={selection:Selection,scope?:AuthorScope,roadCount?:number,planBoard?:string,siteRoads?:boolean,report?:(note:string)=>void}
type PlaceAction=Extract<Action,{action:'place'|'light'|'shape'|'build'}>
type Edit=Extract<Action,{action:'edit'}>

function change(site:Compiled,n:Node,a:Edit,targets:Set<string>):Node {
  const b=n.body
  const delta=localMotion(site,n,[a.dx??0,a.dy??0,a.dz??0],targets)
  const node={...n,position:n.position.map((v,i)=>v+delta[i]) as XYZ,
    rotation:[n.rotation[0],n.rotation[1]+(a.yaw??0),n.rotation[2]] as XYZ,
    scale:n.scale.map(x=>x*(a.size??1)) as XYZ,
    tint:a.tint??n.tint,name:a.rename??n.name,visible:a.visible??n.visible}
  const local={...b}
  if(a.gradePercent!==undefined){
    if(local.kind!=='path'||local.use!=='road')throw Error('只能整平普通道路。')
    if(a.gradePercent===0)delete local.gradeLimit
    else if(a.gradePercent<2)throw Error('最大坡度可选 2% 到 100%，关闭整平请用 0。')
    else local.gradeLimit=a.gradePercent/100
  }
  if(a.abundance!==undefined||a.clump!==undefined){
    if(local.kind!=='scatter'||!local.grove)throw Error('要改疏密或每片大小，请先选择整片花草。')
    local.grove={abundance:a.abundance??local.grove.abundance,clump:a.clump??local.grove.clump}
  }
  if(a.material) {
    if(local.kind==='building')local.wall=a.material
    else if('surface' in local)local.surface=a.material
    else throw Error('所选物件没有可替换的表面，请使用染色或更换资产。')
  }
  if(a.asset) {
    if(local.kind==='prop'){
      if(local.asset!==a.asset)delete local.variant
      local.asset=a.asset
    }else if(local.kind==='scatter'){
      if(local.assets[0]!==a.asset)delete local.variant
      local.assets=[a.asset]
    }
    else throw Error('只有模型或散布能替换资产。')
  }
  for(const k of ['width','depth','height','entry','roof','frame','tiles','trim','floors','floorHeight','glow','density','power'] as const) {
    if(a[k]===undefined)continue
    if(k in local||k==='height'&&local.kind==='prop')Object.assign(local,{[k]:a[k]})
    else throw Error(n.name+' 不支持此属性 '+k)
  }
  return relocate(site,n,nodeSchema.parse({...node,body:local}),a.dy!==undefined)
}

export function interpret(site:Compiled,proposal:Instructions,context:IntentContext={selection:{ids:[]}}):Op[]{
  const input=instructionSchema.parse(proposal)
  const {world}=site,{selection:sel}=context
  if(context.scope)checkScope(context.scope,sel,input)
  const count=roadCountRule(context.scope,context.roadCount)
  if(count!==undefined){
    const a=input.actions[0]
    const actual=a.action==='connections'?a.via.length:a.action==='parallel'?a.count:0
    if(count!==actual)throw Error('要求 '+count+' 条，方案有 '+actual+' 条。请按指定数量铺路，每条经过不同位置。')
  }
  // Closing the circuit is an explicit author choice. Resolve it before
  // computing the curve hull so the closing bend is included in the bounds.
  if(context.scope==='loop'){
    const a=input.actions[0]
    if(a.action!=='path'||!a.points?.length)throw Error('请说说这条环路要经过哪些地方。')
    if(JSON.stringify(a.points[0])!==JSON.stringify(a.points.at(-1)))a.points.push(a.points[0])
  }
  const board=world.boards.find(b=>b.id===context.planBoard&&b.role==='plan')
  const land=input.actions.find(a=>a.action==='land'||a.action==='coast')
  const span=land?.span??world.terrain.span
  if(board&&input.actions.some(a=>a.action==='straight'))
    throw Error('标定图上的路请用图中端点画出。')
  const plan=expandRoutes(input,span,!!sel.stroke)
  const crossings=new Set<string>()
  const checkRoute=roadAudit()
  const at=(p:XZ|Direction):XZ=>{
    if(typeof p==='string')return bearingPoint(p,span/4)
    const [x,z]=p
    return board?planPoint(board,[x/100,z/100],span):[(x/100-.5)*span,(z/100-.5)*span]
  }
  const edge=sel.stroke?0:routeExtent(plan,span)
  const surfacePick=sel.stroke?.surface
  if(sel.stroke){
    if(plan.title!==undefined||plan.story!==undefined||plan.actions.some(a=>['land','sea','coast','sky'].includes(a.action)))
      throw Error('局部笔迹不能修改工程信息、全局地形或光照。请只操作选区。')
    if(surfacePick&&plan.actions.some(a=>!('target' in a)||a.action==='redraw'))
      throw Error('仅可编辑命中的可见物件。请用 edit、remove、duplicate、lock 或 unlock。')
  }
  const editArea=sel.stroke&&!surfacePick?outline(sel.stroke):undefined
  const focus=sel.hit??(editArea?bounds(editArea).center:undefined)
  const ids=new Set(world.nodes.map(n=>n.id))
  const ops:Op[]=[]
  const batches:Batch[]=[]
  const pending:Pending=new Map()
  const approaches:Approach[]=[]
  const nodes=new Map(world.nodes.map(n=>[n.id,n]))
  function currentWorld():World {
    const terrain={...world.terrain}
    for(const op of ops)if(op.op==='terrain')Object.assign(terrain,op.values)
    return {...world,terrain,nodes:[...nodes.values()]}
  }
  const paths=new Map(site.ground.roads)
  const stamp=(label:string,i:number)=>{
    const key='n_'+hash(world.seed+':'+label+':'+i).toString(36)
    let id=key,k=1
    while(ids.has(id))id=key+'_'+k++
    ids.add(id)
    return id
  }
  function put(node:Node,op:'insert'|'replace'='insert'){
    ops.push({op,node});nodes.set(node.id,node)
    if(node.body.kind==='path'){
      const b=node.body
      paths.set(node.id,{node,route:b,curve:routeCurve(node,b),width:b.width*node.scale[0]})
    }
  }
  // Resolve an instance only if the action touches it. Consecutive edits
  // target the same promoted ID, even after assigning it a new name.
  const authors=new Map<string,string>()
  const scope=surfacePick?matchStroke(site,sel.stroke!).map(n=>n.id).filter(id=>!sel.ids.length||sel.ids.includes(id)):
    sel.ids.length?sel.ids:sel.stroke?matchStroke(site,sel.stroke).map(n=>n.id):undefined
  function lookup(key:string,action:string):Node[] {
    let matches:Node[]
    if(key==='selection'||key==='选中'){
      matches=(scope??[]).map(id=>nodes.get(authors.get(id)??id)??site.byId.get(id)).filter((n):n is Node=>!!n)
    }else {
      const all=scope?scope.map(id=>nodes.get(authors.get(id)??id)??site.byId.get(id)).filter((n):n is Node=>!!n):[...nodes.values()]
      const exact=all.filter(n=>n.id===key||n.name===key||n.group===key&&key)
      matches=exact.length?exact:all.filter(n=>n.name.includes(key)&&key||n.body.kind===key||n.body.kind==='prop'&&n.body.asset===key)

    }
    if(!matches.length)throw Error('没有匹配「'+key+'」的可编辑物件，请在场景树选中目标。')
    const singles=matches.filter(n=>!nodes.has(n.id)&&site.byId.get(n.id)?.sample!==undefined)
    if(singles.length&&action==='arrange')throw Error('请先把选中物件单独提取出来。')
    if(singles.length&&action!=='remove'&&action!=='duplicate') {
      const active={...site,world:{...world,nodes:[...nodes.values()]}}
      const {ops:extra,promoted}=separate(active,singles.map(n=>n.id))
      for(const x of extra)if(x.op==='replace'||x.op==='insert')put(nodeSchema.parse(x.node),x.op)
      for(const [id,n] of promoted)authors.set(id,n.id)
      // An author and one of its samples can both be selected. Use the
      // replacement with the exclusion already applied, never the stale layer.
      return matches.map(n=>promoted.get(n.id)??nodes.get(n.id)??n)
    }
    return matches
  }
  function region(a: z.infer<typeof extent>):XZ[]{
    if(editArea)return editArea
    if(a.outline)return a.outline.map(at)
    if(a.radius)return circle(a.at?at(a.at):focus??[0,0],a.radius,32)
    return rect(a.at?at(a.at):[0,0],span*.96)
  }
  function item(key:string):Item {
    const data=site.library.get(key)??[...site.library.values()].find(i=>i.name===key)
    if(!data)throw Error('当前资产库没有「'+key+'」，请先导入模型或生成资产。')
    return data
  }
  function place(a:PlaceAction,i:number) {
    const road=a.along?[...paths.values()].find(p=>p.node.name===a.along||p.node.id===a.along):undefined
    if(a.along&&!road)throw Error('找不到要沿用的路径 '+a.along)
    const {name,note,lift=0,count=1,scale=1}=a
    const asset=a.action==='place'?item(a.asset):undefined
    const random=rng(hash(name)+world.seed)
    const base=focus??(a.at?at(a.at):[0,0] as XZ)
    const side=a.side??'right',across=side==='both'?2:1,perSide=Math.ceil(count/across)
    const front=a.action==='build'?a.depth+2*((a.porch??.35)+.3):'depth' in a?a.depth:asset?asset.radius*2:0
    const interval=('width' in a?a.width:Math.max(.8,front))*scale
    // Fit rows before constructing meshes. An overfull street is a conflict,
    // not a reason to silently discard half the placements.
    if(road&&a.action==='build'&&perSide>1&&interval*perSide>road.curve.length)
      throw Error(name+' 的面宽总和超过路段，请减少数量或延长道路。')
    for(let j=0;j<count;j++) {
      let pos:XZ=[...base], direction=a.yaw??0
      // Count repeats a specification, including its clearances. Never
      // shrink a required opening while varying a row of facades.
      const size=scale
      const sign=side==='center'?0:side==='left'||(side==='both'&&j%2===1)?-1:1
      const along=(Math.floor(j/across)+.5)/perSide
      const offset=road?sign*(road.width*.5+front*.5*size+(a.gap??(a.action==='build'?1.45:.38))):0
      if(road)pos=[0,0]
      else if(count>1){
        const theta=j*2.399963,rad=(a.gap??interval)*Math.sqrt(j)
        pos=[base[0]+Math.sin(theta)*rad,base[1]+Math.cos(theta)*rad]
        if(!('yaw' in a))direction=random()*360
      }
      const common={id:stamp(name,i*512+j),name:count===1?name:name+' '+(j+1),group:count===1?'':name,note,
        position:v3(pos,lift),rotation:[0,direction,0],scale:[size,size,size],
        anchor:road?{path:road.node.id,t:along,side:offset,face:!!sign}:undefined}
      pending.set(common.id,{yawExplicit:a.yaw!==undefined,allowWater:false,
        eitherSide:a.side===undefined&&context.siteRoads&&!sel.stroke&&!context.planBoard})
      if(a.action==='build'){
        const {width,depth,floors,floorHeight,frame,roof,wall,trim,tiles,stepped,glow,detail,porch,entry}=a
        put(nodeSchema.parse({...common,body:{kind:'building',width,depth,floors,floorHeight,frame,roof,wall,trim,tiles,entry,
          porch,stepped,glow,detail:detail??.85}}))
      }else if(a.action==='place')put(nodeSchema.parse({...common,body:{kind:'prop',asset:asset!.id,height:a.height,solid:asset!.solid}}))
      else if(a.action==='shape'){
        const {shape,width,height,depth,surface}=a
        const area=shape==='extrusion'&&editArea?editArea.map(p=>[p[0]-pos[0],p[1]-pos[1]]):undefined
        put(nodeSchema.parse({...common,body:{kind:'shape',shape,width,height,depth,surface,area,...(a.walkable?{walkable:true}:{})}}))
      }else put(nodeSchema.parse({...common,body:{kind:'light',color:a.color,power:a.power,distance:a.distance}}))
    }
  }
  if(plan.title||plan.story)ops.push({op:'info',values:{...(plan.title?{title:plan.title}:{}),...(plan.story?{story:plan.story}:{})}})
  const ordered=[...plan.actions.entries()].sort(([,a],[,b])=>Number(b.action==='path')-Number(a.action==='path'))
  for(const [i,a] of ordered){
    const key=a.action
    if(key==='sea')ops.push({op:'terrain',values:{water:a.level}})
    else if(key==='coast') {
      const {action,level,...values}=a
      ops.push({op:'terrain',values:{...values,water:level}})
    }else if(key==='land'||key==='sky'){
      const {action,...values}=a
      if(!Object.keys(values).length)throw Error('模型没有提供环境参数。')
      ops.push({op:action==='land'?'terrain':'sky',values} as Op)
    }else if(key==='approach'){
      if(sel.stroke)throw Error('连接门口前请先清除笔迹，或按原笔迹画一条普通路。')
      const from=typeof a.from==='string'?bearingPoint(a.from,(span-a.width)/2):at(a.from)
      if(a.width>=span)throw Error('道路比地图还宽。')
      approaches.push({...a,id:stamp(a.name,i),from})
    }else if(key==='path'){
      const points=sel.stroke?.points??a.points?.map(p=>typeof p==='string'?bearingPoint(p,edge):at(p))
      if(!points||points.length<2)throw Error('请画出这条路径的走向。')
      if(context.scope==='loop'&&Math.abs(polygonArea(points))<1e-6)throw Error('这条路没有围出面积，请指定三个以上不在同一直线上的位置。')
      if(!sel.stroke)checkRoute(a,points)
      const {name,note,use,width,surface,height,border}=a
      if(a.gradePercent!==undefined&&use!=='road')throw Error('只能整平普通道路。')
      const grade=a.gradePercent===undefined?{}:{gradeLimit:a.gradePercent/100}
      const id=stamp(name,i)
      if(plan.crossings.has(i))crossings.add(id)
      put(nodeSchema.parse({id,name,note,
        body:{kind:'path',use,points,width,surface:surface??(use==='bridge'?'board':'paving'),height,border,...grade}}))
    }else if(key==='plant'){
      const {name,note}=a
      const body={...planting(region(a),a.assets.map(item),a.abundance,a.clump),seed:hash(name+':'+i+':'+world.seed)}
      put(nodeSchema.parse({id:stamp(name,i),name,note,body}))
    }else if(key==='scatter'||key==='brush'){
      const area=region(a),{name,note}=a
      const body=key==='scatter'?{kind:'scatter',area,assets:a.assets.map(x=>item(x).id),
        seed:hash(name+':'+i+':'+world.seed),density:a.density,spacing:a.spacing,minScale:a.minScale,
        maxScale:a.maxScale,maxSlope:a.maxSlope,avoidRoads:a.avoidRoads}
        :{kind:'patch',area,mode:a.mode,amount:a.amount,fade:a.fade,surface:a.surface}
      put(nodeSchema.parse({id:stamp(name,i),name,note,body}))
    }else if(key==='arrange'){
      if(sel.stroke)throw Error('要往上摆物品，请清掉笔迹并选中一个物件。')
      const queued=scope?[]:batches.flatMap(b=>b.children).filter(n=>n.name===a.target||n.id===a.target)
      const targets=queued.length?queued.concat([...nodes.values()].filter(n=>n.name===a.target||n.id===a.target)):lookup(a.target,'arrange')
      if(targets.length!==1)throw Error('找到多个位置，请只选中一个物件。')
      if(a.variants&&a.variants.length!==a.assets.length)throw Error('请逐件选择款式。')
      const children=a.assets.map((asset,index)=>{
        const {name,solid,id,variants}=item(asset)
        const variant=a.variants?.[index]??0
        if(variant>=(variants?.length??1))throw Error('「'+name+'」没有这种款式。')
        return nodeSchema.parse({id:stamp(name,i),name,body:{kind:'prop',asset:id,solid,...(variants&&a.variants?{variant}:{})}})
      })
      batches.push({parent:targets[0].id,children,side:a.side})
    }else if('target' in a){
      const targets=lookup(a.target,key),targetIds=new Set(targets.map(n=>n.id))
      const current=ops.length&&(key==='duplicate'||key==='edit'&&targets.some(n=>n.rest))?compile(currentWorld()):site
      if(key==='duplicate'){
        for(const n of duplicateGroup(current,targets,name=>stamp(name,i)))put(n)
      }else if(key==='remove'){
        const deletions=removeNodes({...site,world:{...world,nodes:[...nodes.values()]}},targets.map(n=>n.id))
        for(const m of deletions){ops.push(m);if(m.op==='delete')nodes.delete(m.id);else if(m.op==='replace')nodes.set(m.node.id,nodeSchema.parse(m.node))}
      }else for(const n of targets){
        if(key==='edit')put(change(current,n,a,targetIds),'replace')
        else if(key==='redraw'){
          if(!sel.stroke)throw Error('请先画出新轮廓。')
          const b=n.body
          if(b.kind!=='path'&&!('area' in b))throw Error('该物件没有可重画的轮廓。')
          put(releaseDoor(nodeSchema.parse({...n,position:[0,n.position[1],0],rotation:[0,0,0],scale:[1,n.scale[1],1],
            body:b.kind==='path'?{...b,points:sel.stroke.points}:{...b,area:editArea}})),'replace')
        }
        else ops.push({op:'lock',id:n.id,value:key==='lock'})
      }
    }else place(a,i)
  }
  finishLayout(site,nodes,ops,pending,approaches,context,crossings)
  if(batches.length)placeBatches(currentWorld(),nodes,batches,put)
  if(context.scope==='selected'){
    // A dependent endpoint is a second authored object. Respect the user's
    // explicit edit boundary even if following the door would be convenient.
    const prior=new Map(nodes)
    reconcileEntrances(nodes,new Map(world.nodes.map(n=>[n.id,n])))
    for(const [id,n] of nodes)if(n!==prior.get(id)&&!sel.ids.includes(id))
      throw Error('这次修改还要移动「'+n.name+'」的终点。请一并选中道路，或用自由创作预览联动。')
  }
  return ops
}
