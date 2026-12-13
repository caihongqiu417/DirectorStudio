// Timeline owns its solver instances. The clock advances in work frames,
// never from render callbacks, and never with a negative physics timestep.
export const phases=Object.freeze(['scene','actors','grasp','rigid','cloth','environment'])
const clone=structuredClone
const check=(ok,message)=>{if(!ok)throw new Error(message)}
const unique=(items,name)=>{
  check(Array.isArray(items),name+' must be an array')
  const ids=new Map()
  for(const item of items){
    check(typeof item?.id==='string'&&item.id&&!ids.has(item.id),'Missing or duplicate '+name+' ID '+item?.id)
    ids.set(item.id,item)
  }
  return ids
}

function mul([x,y,z,w],[a,b,c,d]){
  return [w*a+x*d+y*c-z*b,w*b-x*c+y*d+z*a,w*c+x*b-y*a+z*d,w*d-x*a-y*b-z*c]
}
const inverse=([x,y,z,w])=>[-x,-y,-z,w]
const unit=q=>{
  const len=Math.hypot(...q)
  check(q.length===4&&Number.isFinite(len)&&len>0,'Invalid rotation')
  return q.map(x=>x/len)
}
const identity=[0,0,0,1]

// Scene anchors and collision proxies have derived world-space fields.
// Move those too when the solver replaces a sampled pose.
function moved(previous,patch){
  const body={...previous,...patch}
  if(!previous?.position||(!patch.position&&!patch.rotation)||(!previous.anchors&&!previous.proxies))return body
  const q=mul(unit(body.rotation??identity),inverse(unit(previous.rotation??identity)))
  const rotate=v=>mul(mul(q,[...v,0]),inverse(q)).slice(0,3)
  const move=p=>rotate(p.map((v,i)=>v-previous.position[i])).map((v,i)=>v+body.position[i])
  for(const field of ['anchors','proxies']){
    if(!previous[field]||patch[field])continue
    body[field]=previous[field].map(p=>({...p,
      ...(p.position&&{position:move(p.position)}),
      ...(p.worldNormal&&{worldNormal:rotate(p.worldNormal)}),
      ...(p.rotation&&{rotation:unit(mul(q,p.rotation))})}))
  }
  return body
}

function merge(frame,partial,phase){
  check(partial&&typeof partial==='object'&&!partial.then,'Expected synchronous '+phase+' output')
  if(partial.bodies){
    const bodies=unique(frame.bodies,'body')
    for(const [id,patch] of unique(partial.bodies,'body')){
      const old=bodies.get(id)
      bodies.set(id,phase==='rigid'?moved(old,patch):{...old,...patch})
    }
    frame.bodies=Array.from(bodies.values())
  }
  if(partial.actors){
    const actors=unique(frame.actors,'actor')
    for(const [id,patch] of unique(partial.actors,'actor')){
      const old=actors.get(id)
      actors.set(id,{...old,...patch,joints:{...old?.joints,...patch.joints}})
    }
    frame.actors=Array.from(actors.values())
  }
  if(partial.events)frame.events.push(...partial.events)
  if(partial.channels)frame.channels={...frame.channels,...partial.channels}
}

// Feedback enters only the consumer's input. A previous miss must not appear
// as a new miss in the event log, and a water impulse must be applied once.
function nextFrame(delta,environment){
  const bodies=delta.bodies??[]
  const known=new Set(bodies.map(b=>b.id))
  const failures=(delta.events??[]).filter(e=>e.type==='rigid.missed'||
    (e.type==='rigid.released'&&e.reason!=='command'&&e.reason!=='constraintEnded'))
  // Newer environment solvers distinguish the measured impulse from
  // end-of-step buoyancy + drag intended for integration on the next frame.
  const impulses=(environment?.feedback??environment?.impulses??[]).filter(c=>known.has(c.body)).map(c=>({
    type:'rigid.impulse',body:c.body,impulse:c.impulse,point:c.position
  }))
  return clone({bodies,failures,impulses})
}

export function createTimeline({fps,length,systems={},sample=()=>({}),dynamicIds=[],
                                interval=Math.max(1,Math.round(fps)),maxCheckpoints=12}){
  check(Number.isFinite(fps)&&fps>0,'Invalid fps')
  for(const n of [length,interval,maxCheckpoints])check(Number.isSafeInteger(n)&&n>0,'Invalid timeline length or checkpoint limit')
  systems={...systems}
  const ids=new Set(dynamicIds)
  const stack=phases.filter(name=>systems[name]).map(name=>[name,systems[name]])
  for(const [name,system] of Object.entries(systems)){
    check(phases.includes(name)&&['step','snapshot','restore'].every(k=>typeof system?.[k]==='function'),
      'Unknown or incomplete system '+name)
  }
  let current=-1,feedback=nextFrame({}),result=null,disposed=false,invalid=false
  const saved=new Map()
  const save=()=>{
    const states=stack.map(([,s])=>s.snapshot())
    saved.set(current,clone({states,feedback}))
    if(saved.size>maxCheckpoints+1)saved.delete([...saved.keys()][1])
  }
  function rewind(target){
    let best=-1
    for(const tick of saved.keys())if(tick<target&&tick>best)best=tick
    const prior=clone(saved.get(best))
    invalid=true
    stack.forEach(([,s],i)=>s.restore(prior.states[i]))
    feedback=prior.feedback
    current=best
    result=null
    invalid=false
  }
  function step(tick){
    const frame={tick,time:tick/fps,dt:1/fps,bodies:[],actors:[],events:[],channels:{}}
    merge(frame,clone(sample(tick)),'sample')
    let rigid={}
    for(const phase of phases){
      const system=systems[phase]
      if(system){
        const extra=phase==='rigid'?feedback.impulses:phase==='grasp'?feedback.failures:[]
        const input=extra.length?{...frame,events:[...frame.events,...extra]}:frame
        const output=system.step(input)
        check(!output?.then,'Expected synchronous '+phase+' output')
        const delta=clone(output)
        merge(frame,delta,phase)
        if(phase==='rigid')rigid=delta
      }
      if(phase==='scene'&&feedback.bodies.length){
        const authored=unique(frame.bodies,'body')
        const carry=feedback.bodies.filter(b=>{
          const old=authored.get(b.id)
          return ids.has(b.id)||old?.mode==='dynamic'||!old?.position
        })
        merge(frame,{bodies:carry},'rigid')
      }
    }
    feedback=nextFrame(rigid,frame.channels.environment)
    current=tick
    result=frame
    if((tick+1)%interval===0)save()
  }
  function at(tick){
    check(!disposed,'Disposed timeline')
    check(Number.isSafeInteger(tick)&&tick>=0&&tick<length,'Frame outside work')
    if(invalid||tick<current)rewind(tick)
    try{
      while(current<tick)step(current+1)
      return clone(result)
    }catch(error){
      invalid=true
      throw error
    }
  }
  function dispose(){
    if(disposed)return
    disposed=true
    result=feedback=null
    saved.clear()
    for(const [,s] of stack.toReversed())s.dispose?.()
  }
  try{save()}catch(error){dispose();throw error}
  return {fps,length,at,dispose,get tick(){return current},get checkpoints(){return [...saved.keys()]}}
}
