import { buildNavigation, compileLandform, horizontal, navigationSchema, replayWalk, traceSight, traversalSchema,
  type Journey, type NavigationInput, type Rejection, type Traversal as Rules, type World, type XYZ } from '../sdk/index.js'

import {assemblyView} from './project-layers.js'

export type Probe={world:World,assembly?:Uint8Array,data:NavigationInput,rules:Rules,automatic:boolean,endpoints?:[string,string]}
function measure({world,assembly,data,rules,automatic,endpoints=['A','B']}:Probe){
  const start=performance.now()
  let cfg=traversalSchema.parse(rules)
  const site=compileLandform(assemblyView(world,assembly,cfg.radius)??world),markers=navigationSchema.parse(data)
  let graph=buildNavigation(site,markers,cfg)
  const directFailure=automatic?graph.rejections[0]:undefined
  if(automatic&&!graph.route(...endpoints)){
    cfg={...cfg,mode:'square'}
    graph=buildNavigation(site,markers,cfg)
  }
  const [a,b]=endpoints
  const from=graph.vertices[graph.markers.get(a)!],to=graph.vertices[graph.markers.get(b)!]
  if(!from||!to)throw Error('找不到这条路线的起点或终点。')
  const eye=([x,y,z]:XYZ):XYZ=>[x,y+cfg.height,z]
  const sight=traceSight(site,eye(from),eye(to))
  const compact=(route:Journey|null)=>{
    if(!route)return null
    const {segments,...result}=route
    return {...result,walk:replayWalk(site,route,cfg),roads:[...new Set(segments.flatMap(s=>s.kind==='path'&&s.source?[s.source]:[]))]}
  }
  const forward=compact(graph.route(a,b)),reverse=compact(graph.route(b,a))
  // Show real failed samples, never attribute the whole search to a
  // single failed edge somewhere else on the map.
  const first=new Map<string,Rejection>()
  for(const e of directFailure?[directFailure,...graph.rejections]:graph.rejections){
    const key=e.reason+'|'+e.blocker+'|'+e.source
    if(!first.has(key))first.set(key,e)
  }
  const outside=cfg.mode==='paths'?markers.markers.filter(m=>'at' in m&&
    !site.ground.decks.some(r=>site.ground.deckAt(r,horizontal(graph.vertices[graph.markers.get(m.id)!])))).map(m=>m.id):[]
  return {data:markers,rules:cfg,from,to,forward,reverse,sight,outside,directFailure,rejected:graph.rejections.length,
    examples:[...first.values()],samples:graph.samples,elapsedMs:performance.now()-start}
}
export type Measurement=ReturnType<typeof measure>
export type Answer={result:Measurement}|{error:string}
const worker=self as unknown as {onmessage:(e:MessageEvent<Probe>)=>void,postMessage:(answer:Answer)=>void}
worker.onmessage=({data})=>{
  try{worker.postMessage({result:measure(data)})}
  catch(e){worker.postMessage({error:e instanceof Error?e.message:String(e)})}
}
