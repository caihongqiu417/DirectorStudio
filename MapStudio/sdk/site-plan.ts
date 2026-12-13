import type {Action,IntentContext} from './instructions.js'
import {nodeSchema,type Node,type XZ} from './model.js'
import type {Compiled} from './compiler.js'
import type {Op} from './session.js'
import {arrange,type LotOptions} from './layout.js'
import {alignEntrance,doorOwner,doorPoint} from './entrances.js'
import {siteLandRoads} from './road-siting.js'
import {deg,dist,horizontal} from './geometry.js'

export type Approach=Omit<Extract<Action,{action:'approach'}>,'from'>&{id:string,from:XZ}
export type Pending=Map<string,LotOptions>

/** Dependency order for a single proposed edit. Fit ordinary roads first,
 * then the buildings that paths lead to, then the approaches themselves.
 * Only the remaining lots may compete for the space left beside those paths.
 * A named destination is resolved once to its stable author ID. */
export function finishLayout(site:Compiled,nodes:Map<string,Node>,ops:Op[],pending:Pending,
    approaches:Approach[],context:IntentContext,crossings:ReadonlySet<string>){
  const {world}=site
  const fit=context.siteRoads&&!context.selection.stroke&&!context.planBoard
  const roads=new Set(ops.flatMap(op=>op.op==='insert'&&op.node.body.kind==='path'&&op.node.body.use==='road'?[op.node.id]:[]))
  if(!pending.size&&!approaches.length&&!(fit&&roads.size))return
  const terrain={...world.terrain}
  for(const op of ops)if(op.op==='terrain')Object.assign(terrain,op.values)
  const base=()=>({...world,terrain,nodes:[...nodes.values()].filter(n=>!pending.has(n.id))})
  const placed=new Set<string>()
  if(fit&&roads.size){
    const result=siteLandRoads(base(),roads,undefined,undefined,crossings)
    for(const [id,points] of result.points){
      const n=nodes.get(id)
      if(n?.body.kind!=='path')throw Error('找不到要规划的道路。')
      nodes.set(id,{...n,body:{...n.body,points}})
      placed.add(id)
    }
    for(const note of result.notes)context.report?.(note)
  }
  function place(ids:string[]){
    if(!ids.length)return
    const requests=ids.map(id=>({node:nodes.get(id)!,...pending.get(id)!}))
    const lots=arrange(base(),site.library,requests,context.selection.stroke)
    for(const [id,node] of lots.points){
      nodes.set(id,node)
      pending.delete(id)
      placed.add(id)
    }
    for(const note of lots.notes)context.report?.(note)
  }
  const destinations=new Set<string>()
  const links=approaches.map(a=>{
    const targets=[...nodes.values()].filter(n=>n.body.kind==='building'&&
      (a.building==='selection'?context.selection.ids.includes(n.id):a.building===n.name||a.building===n.id))
    if(targets.length!==1)throw Error('「'+a.building+'」需要对应一栋建筑，请先单选目标或使用不同的楼名。')
    const owner=targets[0],intent=pending.get(owner.id)
    const side=a.side??'front'
    if(intent){
      destinations.add(owner.id)
      if(!intent.yawExplicit&&!owner.anchor){
        const [x,z]=horizontal(owner.position)
        const yaw=Math.atan2(a.from[0]-x,a.from[1]-z)/deg+(side==='back'?180:0)
        nodes.set(owner.id,{...owner,rotation:[0,yaw,0]})
        intent.yawExplicit=true
      }
    }
    return {a,door:{building:owner.id,side}}
  })
  place([...destinations])
  const fixed=new Set<string>()
  for(const {a,door} of links){
    const owner=doorOwner(nodes,door.building)
    const point=doorPoint(owner,door.side)
    for(const id of fixed){
      const b=nodes.get(id)?.body
      if(b?.kind==='path'&&dist(b.points[0],a.from)<.001&&dist(b.points.at(-1)!,point)<.001)
        throw Error('同一段门前路重复了，请只铺一次。')
    }
    const road=alignEntrance(nodeSchema.parse({id:a.id,name:a.name,
      body:{kind:'path',use:'road',door,points:[a.from,point],width:a.width,surface:a.surface??'paving',...(a.gradePercent===undefined?{}:{gradeLimit:a.gradePercent/100})}}),owner)
    nodes.set(a.id,road)
    fixed.add(a.id)
    ops.push({op:'insert',node:road})
    context.report?.(a.name+' 连到「'+owner.name+'」的'+(door.side==='front'?'正门':'后门')+'台阶，终点随建筑移动。')
  }
  if(fit&&fixed.size)siteLandRoads(base(),fixed,fixed)
  place([...pending.keys()])
  // A later explicit replace/delete still wins. Never rewrite an old object.
  for(const op of ops)if(op.op==='insert'&&placed.has(op.node.id))op.node=nodes.get(op.node.id)!
}
