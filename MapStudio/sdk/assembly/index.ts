import { z } from 'zod'
import { Session, compile, dist, horizontal, makeId, nodeSchema, walk, walker, xyz,
  type Compiled, type Node, type Op, type Surface, type World, type XYZ, type XZ } from '../index.js'
import { add, check, createRecipe, parameterSchema, recipeSchema, sketchSchema, type AssemblySketch,
  type AssemblyParameters, type Recipe } from './profile.js'
import { solve, type Passage, type Solution } from './solve.js'
import { walkingSite } from './walk.js'
import type {Contact} from './prism.js'

export * from './profile.js'
export type { Member, Solution, Passage } from './solve.js'
export * from './prism.js'
export { walkingSite }

export type AssemblyResult=Solution&{recipe:Recipe,ops:Op[],split:boolean}
// 部分修改也可先单独交给语言工具校验。去掉创建时的默认值，防止二次解析时重设其余字段
function fields<T extends z.ZodRawShape>(shape:T){
  const values=Object.entries(shape).map(([key,value])=>{
    const schema=value as z.ZodType
    return [key,z.optional(schema instanceof z.ZodDefault?schema.unwrap():schema)]
  })
  return z.strictObject(Object.fromEntries(values) as {
    [K in keyof T]: z.ZodOptional<T[K] extends z.ZodDefault<infer U>?U:T[K]>
  })
}
export const revisionSchema=z.strictObject({
  parameters:fields(parameterSchema.shape).optional(),
  sketch:fields(sketchSchema.shape).optional(),
  copy:xyz.optional(), split:z.boolean().optional()
})
export type Revision={parameters?:AssemblyParameters,sketch?:Partial<AssemblySketch>,copy?:XYZ,split?:boolean}
// 两边都已由同一个 nodeSchema 规范化，精确比较，连微小的手动移动也会保留
const same=(a:Node,b:Node)=>JSON.stringify(a)===JSON.stringify(b)

/** 从门两侧各退一米，以同一朝向直线进出。walk 可沿墙滑动，所以需要比较两个水平分量 */
export function throughDoor(site:Compiled,door:Passage,thickness:number){
  const run=thickness/2+1
  const floor=site.ground.floor(door.point,door.sill,walker.step)
  if(Math.abs(floor-door.sill)>walker.step||door.sill+door.height-floor<walker.height)return false
  return [-1,1].every(sign=>{
    const [x,z]=add(door.point,door.normal,run*sign),end=add(door.point,door.normal,-run*sign)
    const feet:XYZ=[x,site.ground.floor([x,z],site.ground.height([x,z]),walker.step),z]
    const hit=walk(site,feet,end[0]-x,end[1]-z)
    return dist(horizontal(hit),end)<1e-5
  })
}
function plan(site:Compiled,recipe:Recipe,previous?:Solution,split=false):AssemblyResult{
  const geometry=solve(site,recipe)
  const ops:Op[]=[]
  const old=new Map(previous?.nodes.map(n=>[n.id,n]))
  const current=new Map(site.world.nodes.map(n=>[n.id,n]))
  for(const member of geometry.nodes){
    const node=split?{...member,group:''}:member
    if(old.has(node.id)){
      old.delete(node.id)
      if(!same({...current.get(node.id)!,locked:false},node))ops.push({op:'replace',node})
    }else{
      check(!current.has(node.id),'零件编号已被占用，请重新复制。')
      ops.push({op:'insert',node})
    }
  }
  for(const id of old.keys())ops.push({op:'delete',id})
  check(ops.length,'参数未引起可见变化。')
  // 使用临时预览执行碰撞检查，不改变调用者的工程、历史或正在审阅的提案
  if(geometry.passages.length){
    const probe=new Session(site.world)
    const pending=probe.propose(ops)
    try{
      const candidate=walkingSite(compile(pending.world),[geometry])
      for(const door of geometry.passages){
        check(throughDoor(candidate,door,recipe.parameters.thickness),
          '门前或门后被挡住了，请检查地形、门高和附近的物件。',door.edge)
        geometry.feedback.push({kind:'info',edge:door.edge,text:'行人已从两面走通'})
      }
    }finally{probe.discard(pending.id)}
  }
  return {...geometry,recipe,ops,split}
}

export function buildAssembly(site:Compiled,sketch:AssemblySketch,parameters:AssemblyParameters={}){
  return plan(site,createRecipe(site,sketch,parameters))
}

/** 读取外部配方时先按原局部坐标还原，逐件比对。旧导出的映射、被手改的子件都不能覆盖当前工程 */
export function inspectAssembly(site:Compiled,source:Recipe):Solution{
  const recipe=recipeSchema.parse(source)
  const geometry=solve(site,recipe)
  const actual=new Map(site.world.nodes.map(n=>[n.id,n]))
  check(site.world.nodes.filter(n=>n.group==='拼造型 '+recipe.id).length===geometry.nodes.length,
    '组合零件数量不一致，请检查是否使用了旧配方。')
  for(const n of geometry.nodes){
    const found=actual.get(n.id)
    check(found&&same({...found,locked:false},n),'配方与工程里的零件不一致，请保留手改，或重新打开配套工程。')
  }
  return geometry
}

export function reviseAssembly(site:Compiled,source:Recipe,change:Revision):AssemblyResult{
  const original=recipeSchema.parse(source)
  const old=inspectAssembly(site,original)
  const input=revisionSchema.parse(change)
  const parameters={...original.parameters,...input.parameters}
  const sketch={...original.sketch,...input.sketch}
  if(input.copy)sketch.origin=sketch.origin.map((v,i)=>v+input.copy![i]) as XYZ
  check(!input.split||!(input.copy||input.parameters||input.sketch),'请分开预览拆分和其它修改。')
  const recipe=recipeSchema.parse({id:input.copy?makeId('asm'):original.id,parameters,sketch})
  return plan(site,recipe,input.copy?undefined:old,!!input.split)
}

/** 拆开后可以在同一编号上替换单件，沿用原来的支点和朝向，GLB 使用库内物理高度 */
export function replacePiece(site:Compiled,id:string,change:{surface:Surface}|{asset:string}):Op[]{
  const node=site.world.nodes.find(n=>n.id===id)
  check(node&&!node.group&&(node.body.kind==='shape'||node.body.kind==='prop'),'请选择拆开的形体或模型。')
  if('asset' in change){
    const item=site.library.get(change.asset)
    check(item,'请先导入这个模型。')
    const body={kind:'prop',asset:item.id,height:item.height,solid:item.solid}
    return [{op:'replace',node:nodeSchema.parse({...node,name:item.name,body,rotation:[0,node.rotation[1],0]})}]
  }
  check(node.body.kind==='shape','模型使用自带材质。')
  return [{op:'replace',node:nodeSchema.parse({...node,body:{...node.body,surface:change.surface}})}]
}

const contactSchema=z.strictObject({id:z.string().regex(/^asm_[a-z0-9]{16}_[A-Za-z0-9_-]+$/),
  walkable:z.boolean(),overhead:z.boolean()})
export const manifestSchema=z.strictObject({format:z.literal('zaojing/assemblies@1'),recipes:z.array(recipeSchema).max(2048),
  loose:z.array(contactSchema).max(50000).default([])})
/** 用 Session 的不可变快照绑定配方。撤销、重做仍由原 Session 负责，放弃预览不会写进历史 */
export class AssemblyBook {
  readonly session:Session
  private records=new WeakMap<World,readonly Recipe[]>()
  private loose=new WeakMap<World,Contact[]>()
  constructor(world:World,manifest?:unknown){
    this.session=new Session(world)
    const {recipes,loose}=manifest===undefined?{recipes:[],loose:[]}:manifestSchema.parse(manifest)
    const site=compile(this.session.world)
    check(new Set(recipes.map(r=>r.id)).size===recipes.length,'工程内有重复的组合编号。')
    for(const r of recipes)inspectAssembly(site,r)
    const individual=new Set(world.nodes.filter(n=>!n.group&&n.body.kind==='shape').map(n=>n.id))
    check(loose.every(c=>individual.has(c.id)&&!(c.overhead&&c.walkable))&&new Set(loose.map(c=>c.id)).size===loose.length,
      '拆开后的碰撞记录与独立零件不匹配。')
    this.records.set(this.session.world,recipes)
    this.loose.set(this.session.world,loose)
  }
  get recipes(){return structuredClone(this.records.get(this.session.world)??[])}
  /** 将分散的铺板、头顶梁和轮廓碰撞一起交还给宿主的 walk */
  walking(radius:number=walker.radius){
    const site=compile(this.session.world)
    return walkingSite(site,this.recipes.map(r=>inspectAssembly(site,r)),this.loose.get(site.world),radius)
  }
  stage(value:AssemblyResult|Op[],label:string){
    const next=[...this.recipes]
    const parts=[...this.loose.get(this.session.world)??[]]
    if(!Array.isArray(value)){
      const index=next.findIndex(r=>r.id===value.recipe.id)
      if(value.split){
        check(index>=0,'当前工程没有这个组合。')
        next.splice(index,1)
        parts.push(...Object.values(value.children).map(({id,walkable,overhead})=>({id,walkable,overhead})))
      }else next[index===-1?next.length:index]=recipeSchema.parse(value.recipe)
    }
    const preview=this.session.propose(Array.isArray(value)?value:value.ops,label)
    try{
      const site=compile(preview.world)
      const assemblies=next.map(r=>inspectAssembly(site,r))
      const keep=new Set(preview.world.nodes.filter(n=>!n.group&&n.body.kind==='shape').map(n=>n.id))
      const loose=parts.filter(m=>keep.has(m.id))
      const candidate=walkingSite(site,assemblies,loose)
      for(const [i,solution] of assemblies.entries()){
        for(const door of solution.passages)check(throughDoor(candidate,door,next[i].parameters.thickness),
          '本次改动会挡住已留的门洞，请留出通行位置。',door.edge)
      }
      this.loose.set(preview.world,loose)
      this.records.set(preview.world,next)
      return preview
    }catch(e){this.session.discard(preview.id);throw e}
  }
  save(){
    check(!this.session.preview,'请先采用或放弃当前预览。')
    check(this.records.has(this.session.world),'当前快照缺少配方记录，请通过 AssemblyBook.stage 预览改动。')
    return {world:this.session.world,manifest:manifestSchema.parse({format:'zaojing/assemblies@1',
      recipes:this.recipes,loose:this.loose.get(this.session.world)})}
  }
}
