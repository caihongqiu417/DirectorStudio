// Contact switches for arbitrary stage cues. Geometry stays independent of the cue consumer.
const valid3=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)
const scale=(v,s)=>v.map(x=>x*s)

// Split the segment at box faces. On each open piece the squared distance
// to the box is a quadratic, including rounded corner and edge crossings.
function interval(a,b,half,radius) {
  const v=b.map((x,i)=>x-a[i]), stops=[0,1]
  for(let i=0;i<3;i++) if(v[i]) for(const boundary of [-half[i],half[i]]) {
    const t=(boundary-a[i])/v[i]
    if(t>0&&t<1) stops.push(t)
  }
  stops.sort((s,t)=>s-t)
  let enter=Infinity,exit=-Infinity
  for(let n=1;n<stops.length;n++) {
    const lo=stops[n-1],hi=stops[n],mid=(lo+hi)/2
    if(hi===lo) continue
    let A=0,B=0,C=-radius*radius
    for(let i=0;i<3;i++) {
      const x=a[i]+mid*v[i]
      if(Math.abs(x)<=half[i]) continue
      const d=a[i]-Math.sign(x)*half[i]
      A+=v[i]**2; B+=v[i]*d; C+=d*d
    }
    let start=lo,end=hi
    if(A===0) {
      if(C>1e-12) continue
    } else {
      const disc=B*B-A*C
      if(disc<0) continue
      start=Math.max(lo,(-B-Math.sqrt(disc))/A)
      end=Math.min(hi,(-B+Math.sqrt(disc))/A)
    }
    if(end>start) {enter=Math.min(enter,start);exit=Math.max(exit,end)}
  }
  return enter<exit?[enter,exit]:null
}

export function createZones(options) {
  if(!Array.isArray(options)) throw TypeError('zones must be an array')
  const ids=new Set()
  const defs=structuredClone(options).map(z=>{
    const {id,center,size,yaw=0,travel=[0,0,0],minSources=1,minLoad=0,
      onDelay=0,offDelay=0,rise=.09,fall=.2,probes}=z
    if(typeof id!=='string'||!id||ids.has(id)||!valid3(center)||!valid3(size)||size.some(x=>x<=0)||
       !valid3(travel)||!Number.isFinite(yaw)||!Number.isSafeInteger(minSources)||minSources<1||
       ![minLoad,onDelay,offDelay,rise,fall].every(x=>Number.isFinite(x)&&x>=0)||
       (probes!=null&&(!Array.isArray(probes)||probes.some(x=>typeof x!=='string'))))
      throw RangeError('invalid contact zone '+id)
    ids.add(id)
    const c=Math.cos(yaw),s=Math.sin(yaw)
    function local([x,y,z]) {
      x-=center[0]; z-=center[2]
      return [c*x-s*z,y-center[1],s*x+c*z]
    }
    return {id,local,half:scale(size,.5),travel,minLoad,minSources,onDelay,offDelay,rise,fall,
      filter:probes?new Set(probes):null}
  })
  let memory=defs.map(()=>({on:false,signal:0,pending:0}))
  function step({dt,tick},{probes}) {
    const events=[]
    const zones=defs.map((z,index)=>{
      const state=memory[index], spans=[], stops=new Set([0,1])
      for(const p of probes) {
        if(z.filter&&!z.filter.has(p.id)) continue
        const span=interval(z.local(p.previous??p.position),z.local(p.position),z.half,p.radius)
        if(!span) continue
        const [begin,end]=span
        stops.add(begin);stops.add(end)
        spans.push({begin,end,id:p.id,source:p.actor?'actor/'+p.actor:'body/'+p.body,load:p.load??0})
      }
      const times=[...stops].sort((a,b)=>a-b)
      let load=0,sources=0,contacts=[]
      function animate(seconds) {
        const target=Number(state.on), time=state.on?z.rise:z.fall
        if(seconds>0) state.signal=time?target+(state.signal-target)*Math.exp(-seconds/time):target
      }
      for(let j=1;j<times.length;j++) {
        const lo=times[j-1],hi=times[j],mid=(lo+hi)/2
        const active=spans.filter(x=>x.begin<=mid&&mid<x.end)
        load=active.reduce((sum,x)=>sum+x.load,0)
        sources=new Set(active.map(x=>x.source)).size
        contacts=active.map(x=>x.id)
        const desired=sources>=z.minSources&&load>=z.minLoad
        const seconds=(hi-lo)*dt
        if(state.on===desired) {state.pending=0;animate(seconds);continue}
        const wait=Math.max(0,(desired?z.onDelay:z.offDelay)-state.pending)
        if(wait>seconds+1e-12) {state.pending+=seconds;animate(seconds);continue}
        animate(wait)
        state.on=desired;state.pending=0
        const phase=desired?'on':'off'
        events.push({type:'environment.zone.'+phase,zone:z.id,phase,tick,alpha:Math.min(hi,lo+wait/dt),
          load,sources,contacts})
        animate(seconds-wait)
      }
      return {id:z.id,active:state.on,signal:state.signal,offset:scale(z.travel,state.signal),contacts,load,sources}
    })
    return {zones,events:events.sort((a,b)=>a.alpha-b.alpha)}
  }
  function restore(data) {
    if(!Array.isArray(data)||data.length!==defs.length||
      data.some(x=>!x||typeof x.on!=='boolean'||![x.pending,x.signal].every(n=>Number.isFinite(n)&&n>=0)||x.signal>1))
      throw RangeError('invalid zone snapshot')
    memory=structuredClone(data)
  }
  return {step,snapshot:()=>structuredClone(memory),restore}
}
