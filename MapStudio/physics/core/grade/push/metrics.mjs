import {add,sub,dist,rotate,clamp} from '../../../actors/math.mjs'
import {measure} from '../portguard/measure.mjs'

const includes=(c,id)=>c.a===id||c.b===id
const horizontal=(p,q)=>[(p[0]-q[0])*1000,(p[2]-q[2])*1000]
const stages=['Left','Right']

// Tap the same solved frames as the terrain guard. Do not run a second box
// simulation, and do not infer a hit from the box displacement on a slope.
export function capture(take,{id,boxId},open,report=()=>{}){
  const proxies=take.systems.rigid.proxies.filter(p=>p.actor===id)
  const keys=stages.flatMap(side=>['Shin','Foot'].map(part=>({
    side,part,key:proxies.find(p=>p.joint===side+part).id})))
  const centers=[],contacts=[],errors={knee:0,ankle:0}
  let shinImpulse=0,footImpulse=0
  const intercept=project=>{
    const tl=open(project)
    return {length:tl.length,dispose:()=>tl.dispose(),at(t){
      const f=tl.at(t),r=f.channels.rigid
      const j=f.actors.find(a=>a.id===id).joints
      const box=f.bodies.find(b=>b.id===boxId).proxies[0]
      centers.push(box.position.slice())
      for(const {side,part,key} of keys){
        if(part==='Shin'){
          const k=j[side+'Shin'],a=j[side+'Foot']
          const proxy=r.proxies.find(p=>p.id===key)
          const arm=rotate(proxy.rotation,[0,dist(k,a)/2,0])
          for(const [name,v] of [['knee',dist(k,sub(proxy.position,arm))],['ankle',dist(a,add(proxy.position,arm))]]){
            if(1000*v>errors[name]){
              errors[name]=1000*v
              errors[name+'Tick']=t
            }
          }
        }
        const contact=r.contacts.find(c=>includes(c,key)&&includes(c,boxId)&&c.impulse>1e-7)
        if(!contact)continue
        contacts.push({tick:t,side,part,impulse:contact.impulse})
        if(part==='Shin')shinImpulse+=contact.impulse
        else footImpulse+=contact.impulse
      }
      return f
    }}
  }
  const stats=measure(take,{id,boxId},intercept,report)
  const vector=horizontal(centers.at(-1),centers[0])
  const ticks=[...new Set(contacts.map(c=>c.tick))]
  return {stats:{...stats,...errors,vector,shinImpulse,footImpulse,ticks},centers,contacts}
}

export function compare(before,after){
  const a=before.stats,b=after.stats
  const retained=b.travel/a.travel
  const denominator=a.travel*b.travel
  const dot=a.vector[0]*b.vector[0]+a.vector[1]*b.vector[1]
  const angle=denominator>0?Math.acos(clamp(dot/denominator,-1,1))*180/Math.PI:180
  const path=before.centers.map((p,i)=>1000*dist(p,after.centers[i]))
  const rms=Math.sqrt(path.reduce((s,x)=>s+x*x,0)/path.length)
  const peak=Math.max(...path),peakTick=path.indexOf(peak)
  const overlap=b.ticks.filter(t=>a.ticks.includes(t)).length
  const endpoint=Math.hypot(...a.vector.map((v,i)=>v-b.vector[i]))
  const onset=b.ticks.length&&a.ticks.length?b.ticks[0]-a.ticks[0]:null
  return {angle,retained,endpoint,rms,peak,peakTick,overlap,onset}
}
