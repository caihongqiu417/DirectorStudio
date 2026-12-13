import {compile,shot,portable} from './model.mjs'
import {readBVH} from '../sampling/index.mjs'
import {exportBVH} from '../export/index.mjs'
import {auditTake} from '../audit/index.mjs'

let source,take
self.onmessage=({data:m})=>{
  try{
    if(m.op==='open'||m.op==='bvh'){
      let input=m.input
      if(m.op==='bvh'){
        const clip=readBVH(input,m.fps,m.scale)
        input={name:m.name,fps:m.fps,raw:clip.samples}
      }
      const candidate=shot(input)
      const solved=compile(candidate,candidate.edit)
      source=candidate
      take=solved
      self.postMessage({id:m.id,source,take})
    } else if(m.op==='preview'){
      take=compile(source,m.edit)
      self.postMessage({id:m.id,take})
    } else if(m.op==='audit'){
      const clip=compile(source,m.edit)
      const result=auditTake({fps:source.fps,raw:clip.input,config:clip.config,
        bodies:clip.input.map(()=>clip.bodies),actors:clip.solved.map(joints=>({id:'lead',joints})),
        channels:clip.channels,events:clip.edit.enabled?clip.events:undefined})
      self.postMessage({id:m.id,result})
    } else if(m.op==='deliver'){
      // A preview may have been discarded on the UI thread. Resolve the
      // approved edit explicitly so a stale worker cache cannot be exported.
      const approved=compile(source,m.edit)
      const result=m.bvh?exportBVH(approved.solved,{fps:source.fps}):JSON.stringify(portable(source,approved))
      self.postMessage({id:m.id,result})
    }
  }catch(error){self.postMessage({id:m.id,error:error.message})}
}
