import {readRouteFile} from '../../app/travel-points.js'
import {compile} from '../../sdk/compiler.js'
import {buildNavigation,type Traversal} from '../../sdk/navigation.js'
import type {Journey,Rejection} from '../../sdk/network.js'
import type {World} from '../../sdk/model.js'

export type WalkImpact =
  | {state:'unknown'}
  | {state:'clear'|'restored'|'alreadyBlocked'}
  | {state:'lost'|'detour',hit?:Rejection,name?:string}

/** Use the public workbench's initial pair of stops. A service road can
 * be one-way. Compare each direction separately and do not blame a new
 * bend for a connection that was already missing before this proposal. */
export function compareWalk(before:World,after:World,bytes?:Uint8Array,rules:Traversal={}):WalkImpact|undefined{
  const saved=readRouteFile(bytes,before.id)
  if(!saved)return
  if(!saved.data||before.id!==after.id)return {state:'unknown'}
  const {data,pair:[a,b]}=saved
  try{
    const cfg:Traversal={...rules,mode:data.links.length?'links':'paths'}
    const next=compile(after)
    const old=buildNavigation(compile(before),data,cfg)
    const proposed=buildNavigation(next,data,cfg)
    const trips=[[a,b],[b,a]].map(([from,to])=>({
      was:old.route(from,to),now:proposed.route(from,to)
    }))
    function failureOn(route:Journey){
      const used=new Set(route.segments.flatMap(s=>s.source?[s.source]:[]))
      return proposed.rejections.find(r=>r.source&&used.has(r.source)&&
        !old.rejections.some(o=>o.source===r.source&&o.reason===r.reason&&o.blocker===r.blocker))
    }
    function issue(state:'lost'|'detour',hit?:Rejection):WalkImpact{
      const name=hit?.blocker?next.objects.find(o=>o.id===hit.blocker)?.name:undefined
      return {state,hit,name}
    }
    for(const {was,now} of trips)if(was&&!now)return issue('lost',failureOn(was))
    for(const {was,now} of trips)if(was&&now){
      const hit=failureOn(was)
      if(hit&&!now.segments.some(s=>s.source===hit.source))return issue('detour',hit)
    }
    if(trips.some(t=>!t.was&&t.now))return {state:'restored'}
    return {state:trips.some(t=>t.now)?'clear':'alreadyBlocked'}
  }catch{
    // A removed reference or an exceeded sampling budget is inconclusive.
    // The archive and the decision to keep this proposal stay with the user.
    return {state:'unknown'}
  }
}
