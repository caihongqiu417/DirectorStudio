import { z } from 'zod'
import {
  buildNavigation, epsilon, edgeDistance, horizontal, inside, navigationSchema, nodeSchema,
  replayWalk, traceSight, traversalSchema, xz, type Compiled, type XYZ, type Rejection,
} from '../index.js'
import { rearRoute } from './approach.js'

const id=nodeSchema.shape.id
const limit=z.number().nonnegative()
const targets=z.array(id).nonempty().refine(ids=>new Set(ids).size===ids.length,'请勿重复计算同一个目标。')
const route=z.strictObject({
  id,from:id,to:id,
  minWidth:limit.optional(),maxLength:limit.optional(),maxCost:limit.optional(),maxDetour:limit.optional(),
  visibility:z.enum(['clear','hidden']).optional(),direct:z.boolean().optional(),
  // A vector in XZ pointing out of the target's front. Defaults to facing the start.
  rear:z.strictObject({radius:z.number().positive(),halfAngle:z.number().gt(0).max(90).optional(),facing:xz.optional()}).optional(),
}).refine(r=>r.from!==r.to,'起点和终点不能使用同一标记。')

export const playRulesSchema=z.strictObject({
  data:navigationSchema,traversal:traversalSchema.optional(),eyeHeight:z.number().positive().optional(),
  goals:z.array(z.strictObject({id,marker:id,region:id.optional(),minWidth:limit.optional()})).optional(),
  routes:z.array(route),
  zones:z.array(z.strictObject({id,region:id,from:id,targets,minReachable:z.number().int().positive(),maxCost:limit.optional()})).optional(),
  resources:z.array(z.strictObject({id,left:id,right:id,targets,maxRelative:limit.max(2),maxCost:limit.optional()})).optional(),
})
export type PlayRules=z.input<typeof playRulesSchema>
export type PlayReport=ReturnType<typeof evaluatePlaySpace>

/** Pure per-snapshot analysis. A failed direct probe describes only the
 * straight segment, never an arbitrary rejection from another part of a grid.
 * Physical replays are independent evidence, excluded from the rule verdict. */
export function evaluatePlaySpace(site:Compiled,input:PlayRules){
  const {data,routes:tests,goals:stops=[],zones:areas=[],resources:pairs=[],...settings}=playRulesSchema.parse(input)
  const ids=[...tests,...stops,...areas,...pairs].map(test=>test.id)
  if(!ids.length||new Set(ids).size!==ids.length)throw Error('请提供检查项，并为每项使用不同编号。')
  const cfg=traversalSchema.parse(settings.traversal??{})
  const graph=buildNavigation(site,data,cfg)
  const point=(name:string)=>{
    const i=graph.markers.get(name)
    if(i===undefined)throw Error('未知标记 '+name)
    return graph.vertices[i]
  }
  const eye=([x,y,z]:XYZ):XYZ=>[x,y+(settings.eyeHeight??cfg.height*.9),z]
  const used=new Set([...data.markers,...data.regions,...data.links].map(m=>m.id))
  let serial=0
  function unique(){
    while(used.has('probe_'+serial))serial++
    return 'probe_'+serial++
  }
  const probe=unique()
  const markers=new Map(data.markers.map(m=>[m.id,m]))
  const polygon=(region:string)=>{
    const area=data.regions.find(r=>r.id===region)?.area
    if(!area)throw Error('未知区域 '+region)
    return area
  }
  // A route to the same graph vertex is always zero cost, even inside a
  // wall. Probe two distinct, coincident markers to run the full standing
  // clearance test on that exact floor, independent of network connectivity.
  const goals=stops.map(({id,marker,region,minWidth})=>{
    const at=point(marker),m=markers.get(marker)!,copy=unique()
    const test=buildNavigation(site,{
      worldId:data.worldId,markers:[m,{...m,id:copy}],regions:data.regions,
      links:[{id:probe,from:marker,to:copy}],
    },{...cfg,mode:'links',closedLinks:[]})
    const sample=test.route(marker,copy)
    const area=region?polygon(region):undefined,p=horizontal(at)
    const member=!area||inside(p,area)||edgeDistance(p,area)<=epsilon
    const width=sample?.minWidth??null
    return {id,marker,at,member,width,headroom:sample?.minHeadroom??null,
      failure:test.rejections.at(0)??null,ok:member&&!!sample&&(minWidth===undefined||width!==null&&width+epsilon>=minWidth)}
  })
  const routes=tests.map(({id,from,to,minWidth,maxLength,maxCost,maxDetour,visibility,direct,rear})=>{
    const start=point(from),end=point(to)
    const straight=buildNavigation(site,{
      worldId:data.worldId,markers:[markers.get(from)!,markers.get(to)!],regions:data.regions,
      links:[{id:probe,from,to}],
    },{...cfg,mode:'links',closedLinks:[]})
    const first=straight.rejections[0],line=straight.route(from,to)
    const directWalk=line?replayWalk(site,line,cfg):null
    const directFailure:Rejection|null=first?{reason:first.reason,at:first.at,blocker:first.blocker}:null
    const sight=traceSight(site,eye(start),eye(end),Math.min(.1,cfg.radius,cfg.resolution??Infinity))
    const journey=graph.route(from,to)
    const flank=rear?rearRoute(graph,from,to,start,end,rear.radius,rear.halfAngle??60,rear.facing):null
    const issues:string[]=[]
    if(!journey)issues.push('unreachable')
    if(journey){
      if(minWidth!==undefined&&(journey.minWidth===null||journey.minWidth+epsilon<minWidth))issues.push('width')
      if(maxLength!==undefined&&journey.length>maxLength+epsilon)issues.push('length')
      if(maxCost!==undefined&&journey.cost>maxCost+epsilon)issues.push('cost')
      if(maxDetour!==undefined&&(journey.detour===null||journey.detour>maxDetour+epsilon))issues.push('detour')
    }
    if(direct&&directFailure)issues.push('direct')
    if(visibility&&(visibility==='clear')!==!sight)issues.push('visibility')
    if(rear&&!flank)issues.push('rear')
    const walk=journey?replayWalk(site,journey,cfg):null
    const flankWalk=flank?replayWalk(site,flank,cfg):null
    return {id,from,to,start,end,ok:!issues.length,issues,journey,walk,sight,directFailure,directWalk,directLength:line?.length??null,
      flank,flankWalk,extraCost:flank&&journey?flank.cost-journey.cost:null}
  })
  // An area check concerns named destinations inside the polygon, not the
  // fraction of floor covered by raster samples. Count each target only once.
  const zones=areas.map(({id,region,from,targets,minReachable,maxCost})=>{
    const poly=polygon(region)
    if(minReachable>targets.length||targets.includes(from))throw Error('请检查区域目标数量和起点。')
    const costs=graph.costs(from,targets)
    const rows=targets.map((target,i)=>{
      const p=horizontal(point(target)),cost=costs[i]
      const member=inside(p,poly)||edgeDistance(p,poly)<=epsilon
      return {id:target,member,cost,ok:member&&cost!==null&&cost<=(maxCost??Infinity)+epsilon}
    })
    const reachable=rows.filter(r=>r.ok).map(r=>r.id)
    return {id,region,from,rows,reachable,ok:reachable.length>=minReachable}
  })
  const resources=pairs.map(({id,left,right,targets,maxRelative,maxCost})=>{
    if(left===right||targets.includes(left)||targets.includes(right))throw Error('请分别指定双方入口和公共资源。')
    const rows=graph.compare(left,right,targets).map(row=>({...row,
      ok:row.left!==null&&row.right!==null&&row.relative!==null&&row.relative<=maxRelative+epsilon&&
        Math.max(row.left,row.right)<=(maxCost??Infinity)+epsilon}))
    return {id,left,right,rows,ok:rows.every(r=>r.ok)}
  })
  const hits=new Map<string,{blocker:string,routeIds:string[]}>()
  for(const row of routes){
    const blocker=row.directFailure?.blocker
    if(!blocker)continue
    if(!hits.has(blocker))hits.set(blocker,{blocker,routeIds:[]})
    hits.get(blocker)!.routeIds.push(row.id)
  }
  return {ok:[...routes,...goals,...zones,...resources].every(r=>r.ok),routes,goals,zones,resources,
    directImpacts:[...hits.values()],samples:graph.samples}
}
