import { z } from 'zod'
import { assetSchema, boardSchema, makeId, nodeSchema, skySchema, terrainSchema, worldSchema, type Node, type World } from './model.js'
import { dist2, polygonArea } from './geometry.js'
import { catalog } from './library.js'
import { compile, fixedScatterRadius } from './compiler.js'
import {checkDerivedChanges} from './derived-changes.js'
import { checkOpening } from './structure.js'
import {reconcileEntrances} from './entrances.js'
import {restImpact,validateSupports} from './rest-impact.js'
import {GradeConflict} from './profile-fit.js'
import {roadImpact,validateRoadbeds} from './road-impact.js'

// Updates omit untouched fields, including fields that have creation defaults.
// Zod 4 partial() by itself materialises nested defaults on missing keys.
function fields<T extends Record<string,z.ZodType>>(shape:T) {
  const partial=Object.fromEntries(Object.entries(shape).map(([key,type])=>
    [key,z.optional(type instanceof z.ZodDefault?type.unwrap():type)]))
  return z.strictObject(partial as { [K in keyof T]: z.ZodOptional<T[K] extends z.ZodDefault<infer U>?U:T[K]> })
}

/** The only write protocol. The same JSON operations serve UI, agents and importers. */
export const operation = z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('insert'), node:nodeSchema}),
  z.strictObject({op:z.literal('replace'), node:nodeSchema}),
  z.strictObject({op:z.literal('delete'), id:z.string()}),
  z.strictObject({op:z.literal('lock'), id:z.string(), value:z.boolean()}),
  z.strictObject({op:z.literal('terrain'), values:fields(terrainSchema.shape)}),
  z.strictObject({op:z.literal('sky'), values:fields(skySchema.shape)}),
  z.strictObject({op:z.literal('info'), values:fields(worldSchema.pick({title:true,story:true,seed:true,cameras:true}).shape)}),
  z.strictObject({op:z.literal('asset'), asset:assetSchema}),
  z.strictObject({op:z.literal('board'), board:boardSchema}),
  z.strictObject({op:z.literal('removeBoard'), id:z.string()}),
])
export type Op = z.input<typeof operation>
export const operations = z.array(operation).nonempty().max(10000)
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)

function freeze<T>(v:T):T {
  if(v && typeof v==='object' && !Object.isFrozen(v)){
    for(const x of Object.values(v)) freeze(x)
    Object.freeze(v)
  }
  return v
}

/** Validate references once after all operations so forward references work. */
export function readWorld(input:unknown):World {
  const doc=worldSchema.parse(input)
  const assets=catalog(doc)
  const index=new Map(doc.nodes.map(n=>[n.id,n]))
  if(index.size!==doc.nodes.length) throw Error('场景内有重复物件编号。')
  if(new Set(doc.boards.map(b=>b.id)).size!==doc.boards.length) throw Error('参考图编号重复。')
  for(const n of doc.nodes){
    const b=n.body
    checkOpening(n)
    if(n.anchor && (index.get(n.anchor.path)?.body.kind!=='path'||!['prop','building','light','shape'].includes(b.kind)))
      throw Error(n.name+' 依赖一条有效路径。请先解除关联或一并处理沿线物件。')
    if(b.kind==='building' && Math.min(b.width,b.depth)<1.2)
      throw Error(n.name+' 的面宽和进深至少为 1.2 米。')
    if(b.kind==='shape'&&b.shape==='extrusion'&&!b.area)
      throw Error('拉伸轮廓缺少闭合区域。')
    if(b.kind==='shape'&&b.walkable&&(b.shape!=='box'||n.rotation[0]||n.rotation[2]))
      throw Error('可以站上去的地板需要用平放的方体。')
    if('area' in b && b.area && polygonArea(b.area)<.0001) throw Error(n.name+' 的轮廓没有面积。')
    if(b.kind==='path'){
      let length=0
      for(let i=1;i<b.points.length;i++) length+=Math.sqrt(dist2(b.points[i-1],b.points[i]))
      if(length<.01||length*Math.max(n.scale[0],n.scale[2])>50000) throw Error(n.name+' 的路径长度无效。')
    }
    if(b.kind==='scatter'&&b.maxScale<b.minScale) throw Error(n.name+' 的最小尺寸大于最大尺寸。')
    if(b.kind==='scatter')fixedScatterRadius(b,assets)
    for(const key of b.kind==='prop'?[b.asset]:b.kind==='scatter'?b.assets:[])
      if(!assets.has(key)) throw Error(n.name+' 使用了找不到的模型 '+key)
  }
  reconcileEntrances(index)
  validateSupports(doc,assets)
  freeze(doc)
  validateRoadbeds(doc)
  return doc
}

type Change = { added:string[], modified:string[], removed:string[], fields:string[] }
export function changes(before:World,after:World):Change {
  const old=new Map(before.nodes.map(n=>[n.id,n]))
  const diff:Change={added:[],modified:[],removed:[],fields:[]}
  for(const n of after.nodes){
    if(!old.has(n.id)) diff.added.push(n.id)
    else if(!equal(n,old.get(n.id))) diff.modified.push(n.id)
    old.delete(n.id)
  }
  diff.removed=Array.from(old.keys())
  for(const k of ['sky','terrain','assets','boards','seed','title','story','cameras'] as const)
    if(!equal(before[k],after[k])) diff.fields.push(k)
  return diff
}

function apply(doc:World,raw:unknown):World {
  const ops=operations.parse(raw)
  const next={...doc,boards:[...doc.boards],assets:[...doc.assets]}
  const nodes=new Map(doc.nodes.map(n=>[n.id,n]))
  const original=new Map(nodes)
  function requireNode(id:string):Node {
    const n=nodes.get(id)
    if(!n) throw Error('找不到物件 '+id)
    return n
  }
  for(const p of ops){
    switch(p.op){
      case 'lock': nodes.set(p.id,{...requireNode(p.id),locked:p.value}); break
      case 'insert':
        if(nodes.has(p.node.id)||original.has(p.node.id)) throw Error('编号已使用 '+p.node.id)
        nodes.set(p.node.id,p.node)
        break
      case 'replace': case 'delete': {
        const id=p.op==='delete'?p.id:p.node.id, n=requireNode(id)
        // A single agent message must not unlock and overwrite a hand placement.
        if(n.locked||original.get(id)?.locked) throw Error(n.name+' 已锁定，请单独解锁并确认。')
        if(p.op==='delete') nodes.delete(id)
        else nodes.set(id,p.node)
        break
      }
      case 'asset': next.assets.push(p.asset); break
      case 'board': next.boards=next.boards.filter(b=>b.id!==p.board.id).concat(p.board); break
      case 'removeBoard': next.boards=next.boards.filter(b=>b.id!==p.id); break
      case 'info': Object.assign(next,p.values); break
      case 'terrain': next.terrain={...next.terrain,...p.values}; break
      case 'sky': next.sky={...next.sky,...p.values}; break
    }
  }
  reconcileEntrances(nodes,original)
  for(const n of doc.nodes){
    if(!n.locked||!n.anchor) continue
    if(!equal(original.get(n.anchor.path),nodes.get(n.anchor.path)))
      throw Error(n.name+' 锁定了沿线路径，请先解除关联。')
  }
  next.nodes=Array.from(nodes.values())
  const result=readWorld(next)
  for(const id of restImpact(doc,result)){
    const n=original.get(id)!
    if(n.locked)throw Error('「'+n.name+'」已锁定。请先单独解锁，才能连同下面的物件一起调整。')
  }
  roadImpact(doc,result,true)
  // A foundation, terrain edit or new obstacle may move locked neighbours
  // without ever addressing their IDs. Use the original lock set even if a
  // planner bundles an unlock into the same proposal.
  if(doc.nodes.some(n=>n.locked)&&ops.some(p=>p.op==='terrain'||p.op==='insert'||p.op==='replace'||
    p.op==='delete'||p.op==='info'&&p.values.seed!==undefined)){
    const locked=new Set(doc.nodes.filter(n=>n.locked).map(n=>n.id))
    checkDerivedChanges(compile(doc),compile(result),locked)
  }
  return result
}

/** A failed single-road edit may offer a separately validated option.
 * Pass [option.op] and option.base to propose() only on explicit request. */
export class RoadGradeAlternative extends Error {
  constructor(message:string,readonly op:Op,readonly percent:number,readonly base:number){
    super(message)
  }
}

function proposeEdit(world:World,ops:readonly Op[],base:number){
  try{return apply(world,ops)}
  catch(e){
    if(!(e instanceof GradeConflict)||!e.percent||ops.length!==1)throw e
    const item=ops[0]
    if(item.op!=='replace'||item.node.id!==e.roadId||item.node.body.kind!=='path')throw e
    const op:Op={op:'replace',node:{...item.node,body:{...item.node.body,gradeLimit:e.percent/100}}}
    // A feasible longitudinal profile alone cannot guarantee the surface,
    // locked neighbours or an edit differing from the current document.
    let next:World
    try{next=apply(world,[op])}catch{throw e}
    if(equal(world,next))throw e
    throw new RoadGradeAlternative(e.message,freeze(operations.parse([op])[0]),e.percent,base)
  }
}

type History = { world:World, label:string }
export type Proposal = {
  readonly id:string, readonly base:number, readonly label:string, readonly mode:'edit'|'undo'|'redo',
  readonly world:World, readonly diff:Change
}

/**
 * Preview is a detached immutable snapshot. Approve consumes exactly the opaque
 * proposal the user reviewed. An old worker, stale tab or second click cannot
 * supply a new world at approval time. No automatic acceptance, including undo.
 */
export class Session {
  #head:World
  #revision=0
  #undo:History[]=[]
  #redo:History[]=[]
  #pending?:Proposal
  constructor(source:unknown, private capacity=60) { this.#head=readWorld(source) }
  get world(){ return this.#head }
  get revision(){ return this.#revision }
  get preview(){ return this.#pending }
  get canUndo(){ return this.#undo.length>0 }
  get canRedo(){ return this.#redo.length>0 }
  get history(){ return this.#undo.map(v=>v.label) }
  propose(ops:readonly Op[],label='修改场景',base=this.revision) {
    if(base!==this.revision) throw Error('工程已变化，请重新预览。')
    return this.#stage(proposeEdit(this.world,ops,base),label,'edit')
  }
  undo() {
    const last=this.#undo.at(-1)
    if(!last) throw Error('尚无可撤销的改动。')
    return this.#stage(last.world,last.label,'undo')
  }
  redo(){
    const last=this.#redo.at(-1)
    if(!last) throw Error('尚无可恢复的改动。')
    return this.#stage(last.world,last.label,'redo')
  }
  #stage(world:World,label:string,mode:Proposal['mode']):Proposal {
    const diff=changes(this.world,world)
    if(!Object.values(diff).some(v=>v.length)) throw Error('方案与当前工程一致。')
    this.#pending=freeze({label,mode,world,id:makeId('review'),base:this.revision,diff})
    return this.#pending
  }
  discard(id:string){
    if(id!==this.#pending?.id) throw Error('要放弃的预览已过期。')
    this.#pending=undefined
  }
  approve(id:string):World {
    const p=this.#pending
    if(!p||p.id!==id||p.base!==this.revision) throw Error('预览已过期。')
    const record={world:this.world,label:p.label}
    if(p.mode==='undo'){
      this.#redo.push(record); this.#undo.pop()
    }else{
      this.#undo.push(record)
      if(this.#undo.length>this.capacity) this.#undo.shift()
      if(p.mode==='redo') this.#redo.pop()
      else this.#redo=[]
    }
    this.#head=p.world
    this.#pending=undefined
    this.#revision++
    return this.world
  }
}
