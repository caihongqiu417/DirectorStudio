import {unit} from './geometry.mjs'

// Convert only handoff/contact points selected by the host, never arbitrary join anchors.
export function sceneGrips(body,interactions=[]){
  const scale=body.scale??[1,1,1]
  const anchors=new Map((body.anchors??[]).map(a=>[a.id,a]))
  const result=new Map()
  function socket(id){
    const a=anchors.get(id)
    if(!a) throw new RangeError('Unknown anchor '+id+' on '+body.id)
    const position=a.local.map((v,i)=>v*scale[i])
    const normal=a.normal?unit(a.normal.map((v,i)=>v/scale[i])):null
    return normal?.some(Boolean)?{id,position,normal}:{id,position}
  }
  for(const a of anchors.values()) if(a.kind==='grip') result.set(a.id,socket(a.id))
  for(const cue of interactions){
    if(cue.kind!=='handoff'||cue.body!==body.id) continue
    for(const role of [cue.giver,cue.receiver]){
      if(!role?.anchor) continue
      const g=socket(role.anchor)
      g.fingers={}
      for(const d of ['thumb','index']) if(role[d]) g.fingers[d]=socket(role[d])
      result.set(g.id,g)
    }
  }
  return [...result.values()]
}

// The rigid backend accepts one driver per prop. Change it atomically in a single step.
export function rigidCommands(events,proxyFor){
  const out=[]
  for(const e of events){
    const body=e.bodyId, tick=e.tick
    if(e.type==='grasp.transfer'||e.type==='grasp.release'){
      const prev=e.from??e
      const proxy=proxyFor(prev.actorId,prev.side)
      if(proxy) out.push({type:'rigid.release',tick,body,proxy})
    }
    if(e.type==='grasp.acquire'||e.type==='grasp.transfer'){
      const proxy=proxyFor(e.actorId,e.side)
      if(!proxy) throw new Error('Missing proxy for '+e.actorId+' '+e.side)
      out.push({type:'rigid.grab',tick,body,proxy})
    }
  }
  return out
}
