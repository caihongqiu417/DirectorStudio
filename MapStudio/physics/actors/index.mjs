import {activeAt,pose} from './pose.mjs'
import {defaults,proxies,sides,sole} from './contacts.mjs'
import {surfaceGaps} from './clearance.mjs'
import {adaptHands} from './hands.mjs'
export {analyzeTrack} from './contacts.mjs'
export {readAcclaim,readBVH} from './sampling/index.mjs'
export {exportBVH} from './export/index.mjs'
export {auditTake} from './audit/index.mjs'

function index(items) {
  const out=new Map()
  for(const item of items){
    if(typeof item.id!=='string'||!item.id||out.has(item.id)) throw Error('Missing or duplicate ID')
    out.set(item.id,item)
  }
  return out
}

export function createSystem(config={}) {
  const {tracks={},surfaces=[],obstacles=[],floor=0,rig={}}=structuredClone(config)
  for(const s of surfaces){
    s.supports??=[]
    if(!s.position||!s.halfExtents?.every(x=>Number.isFinite(x)&&x>0)||
        !s.supports.every(k=>['hand','seat','back'].includes(k)))throw Error('Invalid support '+s.id)
  }
  const references=index(surfaces)
  index(obstacles)
  let state={tick:null,entries:[]}
  return {
    step({tick,dt,bodies=[],actors=[]}){
      if(!Number.isSafeInteger(tick)||tick<0||!(Number.isFinite(dt)&&dt>0))throw Error('Invalid tick or dt')
      const previous=new Map(state.tick+1===tick?state.entries:[])
      const poses=index(bodies),events=[],channels=[],entries=[]
      const objects=obstacles.map(o=>({...o,...poses.get(o.id)})).filter(o=>o.position)
      const supports=surfaces.map(o=>({...o,...poses.get(o.id)}))
      const results=[]
      for(const [id,actor] of index(actors)){
        const prev=previous.get(id)??{}
        const track=Object.hasOwn(tracks,id)?tracks[id]:null
        const pads={...defaults,...rig,...track?.rig}
        const active=activeAt(track,tick,references,poses)
        const signals=[]
        const {j,response,contacts}=pose(actor.joints,active,objects,prev.response??{},dt,pads,floor,signals,supports)
        const parts=proxies(id,j,prev.parts,dt,pads)
        const touching=contacts.filter(c=>c.touching).map(({bodyId,side,kind})=>({bodyId,side,kind}))
        const same=c=>v=>c.kind===v.kind&&c.side===v.side&&c.bodyId===v.bodyId
        for(const c of prev.touching??[])if(!touching.some(same(c)))signals.push({type:'actor.release',...c})
        for(const c of touching)if(!prev.touching?.some(same(c)))signals.push({type:'actor.contact',...c})
        events.push(...signals.map(e=>({...e,actorId:id,tick})))
        const soleGaps={}
        if(floor!==null) for(const side of sides)if(j[side+'Foot'])soleGaps[side]=sole(j,side,pads,floor)
        const clearances=supports.map(o=>surfaceGaps(parts,o))
        const diagnostics=[]
        for(const {bodyId,gaps} of clearances)for(const [part,gap] of Object.entries(gaps)){
          if(gap<-.001)diagnostics.push({type:'overlap',bodyId,part,gap})
        }
        for(const c of contacts)if(c.weight===1&&!c.touching)diagnostics.push({type:'unreached',...c})
        channels.push({id,proxies:parts,contacts,soleGaps,clearances,diagnostics,avoidance:response.hits,shift:response.shift,sweeps:response.sweeps})
        entries.push([id,{parts,response,touching}])
        results.push({...actor,...adaptHands(actor,j),joints:j})
      }
      state=structuredClone({tick,entries})
      return {actors:results,events,channels:{actors:channels}}
    },
    snapshot(){return structuredClone(state)},
    restore(saved){state=structuredClone(saved)}
  }
}
