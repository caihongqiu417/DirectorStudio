// Independent scene families. Only the driver, input and observer live here.
// An optional earlier build is run on exactly the same input for ablation.
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createSystem,home} from './index.mjs'
import {obbGap} from './audit.mjs'
import {add,sub,rotate,product,dot,mul,length} from './math.mjs'
import {strict as assert} from 'node:assert'

const prior=process.argv[2]?(await import(pathToFileURL(resolve(process.argv[2])).href)).createSystem:null
const results=[]
const compare=(name,params,evaluate)=>{
  const before=prior?evaluate(prior):undefined
  const after=evaluate(createSystem)
  results.push({name,params,before,after})
  console.log(JSON.stringify(results.at(-1)))
}
const yaw=a=>[0,Math.sin(a/2),0,Math.cos(a/2)]
const roll=a=>[0,0,Math.sin(a/2),Math.cos(a/2)]
const box=(id,position,size,mass,rotation)=>({id,position,shape:{type:'box',size},mass,rotation})
const time=(tick,fps)=>({tick,time:tick/fps,dt:1/fps})

// Use gravity and initial tilt and angular velocity. Observe independently of contact events
// so missed pairs are still counted. Every object uses a different stable ID.
function fall(make,{height,thickness,mass,heading,direction,fps,count,speed}) {
  const turn=yaw(heading), origin=[.44,0,-.31]
  const point=(x,y)=>add(origin,rotate(turn,[x*direction,y,0]))
  const bodies=[box('deck',point(0,-.06),[8,.12,8],0,turn)]
  const size=[thickness,height,height*.52]
  const tilt=Math.atan(thickness/height)*2
  for(let k=0;k<count;k++){
    const a=k?0:tilt
    const y=(height*Math.cos(a)+thickness*Math.sin(a))*.5
    const b=box('part-'+(count-k),point(k*height*.56,y),size,mass,product(turn,roll(-direction*a)))
    if(!k)b.angularVelocity=rotate(turn,[0,0,-direction*speed])
    bodies.push(b)
  }
  // Sample a second instance at every physics step. There are no moving
  // targets or commands here, so poses must match at every film frame.
  const hz=120, config={bodies,hz}, stride=hz/fps
  assert.ok(Number.isInteger(stride))
  const s=make(config), substeps=make(config)
  const links=bodies.slice(2).map((b,i)=>({from:bodies[i+1].id,to:b.id,impact:null}))
  let maxDepth=0,tickOfMax=0,fallen=0,restDepth=0,substepDepth=0,stepOfMax=0
  function depth(parts) {
    let worst=0
    for(const [i,a] of parts.entries())for(const b of parts.slice(i+1)) {
      if(length(sub(a.p,b.p))<=length(size)) worst=Math.max(worst,-obbGap(a,b))
    }
    return worst
  }
  try {
    for(let tick=0;tick<fps*2;tick++) {
      const frame=s.step(time(tick,fps))
      let parts,worst
      for(let k=0;k<stride;k++) {
        const index=tick*stride+k
        const sample=substeps.step(time(index,hz))
        if(k===stride-1)assert.deepEqual(sample.bodies,frame.bodies)
        parts=sample.bodies.filter(b=>b.id!=='deck').map(b=>({p:b.position,q:b.rotation,r:mul(size,.5)}))
        worst=depth(parts)
        if(worst>substepDepth){substepDepth=worst;stepOfMax=index}
        for(const contact of sample.channels.rigid.contacts) {
          if(contact.impulse<=0)continue
          const link=links.find(l=>(l.from===contact.a&&l.to===contact.b)||(l.from===contact.b&&l.to===contact.a))
          if(link&&link.impact===null) link.impact=index
        }
      }
      fallen=parts.filter(b=>Math.abs(rotate(b.q,[0,1,0])[1])<Math.SQRT1_2).length
      if(worst>maxDepth){maxDepth=worst;tickOfMax=tick}
      restDepth=worst
    }
  } finally{s.dispose();substeps.dispose()}
  return {maxDepth,tickOfMax,restDepth,fallen,hz,substepDepth,stepOfMax,links}
}
for (const [height,thickness,mass,heading,direction,fps,count,speed] of [
  [.13,.018,.07,.73,1,24,6,2],
  [.13,.018,.07,.73,-1,24,6,2],
  [.23,.032,.42,-.47,1,30,7,1.5],
  [.23,.032,.42,-.47,-1,30,7,1.5],
  [.4,.065,1.8,1.2,-1,60,5,3],
  [.18,.021,.2,0,1,24,6,4]
]){
  const input={height,thickness,mass,heading,direction,fps,count,speed}
  compare('fall',input,make=>fall(make,input))
}

// A world-space hand remains on an eccentric handle of a moving assembly.
// Relative travel and inertial deflection must be measured independently.
function moving(make,{type,smooth}) {
  const arm=.35
  const cfg={bodies:[{...box('base',[0,0,0],[.1,.1,.1],0),mode:'kinematic'},
    box('load',[arm,0,0],[.1,.1,.1],1)],
    proxies:[{id:'tip',actor:'a',joint:'palm',radius:.04}],
    joints:[{id:'joint',type,parent:'base',child:'load',axis:type==='slider'?[1,0,0]:[0,1,0],pivot:[0,0,0],limits:[-.75,.75]}]}
  let travel=0,request=0,limits=0,grip=0
  const s=make(cfg)
  try {
    for(let i=0;i<72;i++){
      const theta=smooth?1.5*(1-Math.cos(Math.PI*i/71)):i/24
      const position=[.65*Math.sin(theta),0,.2*Math.cos(theta)-.2], rotation=yaw(theta)
      const palm=add(position,rotate(rotation,[arm,0,.09]))
      const out=s.step({...time(i,24),bodies:[{id:'base',position,rotation}],
        actors:[{id:'a',joints:{palm}}],events:i===0?[{type:'rigid.grab',body:'load',proxy:'tip'}]:[]})
      const j=out.channels.rigid.joints[0]
      travel=Math.max(travel,Math.abs(j.value))
      request=Math.max(request,Math.abs(j.target))
      limits+=Number(!!j.limit)
      const h=out.channels.rigid.holds[0]
      assert.ok(h&&Number.isFinite(h.surfaceGap))
      grip=Math.max(grip,Math.abs(h.surfaceGap))
    }
  } finally{s.dispose()}
  return {travel,request,limits,grip}
}
for(const type of ['hinge','slider'])for(const smooth of [true,false]){
  compare('platform',{type,smooth},make=>moving(make,{type,smooth}))
}

// Rotate gravity as well as the actor. A static hold should not accumulate
// velocity from compensating gravity, even at a different substep frequency.
function carry(make,{hz,heading,mass}) {
  const up=rotate(roll(heading),[0,1,0]),palm=mul(up,.15)
  const cfg={hz,gravity:mul(up,-9.81),bodies:[box('prop',[0,0,0],[.2,.2,.2],mass,roll(heading))],
    proxies:[{id:'tip',actor:'a',joint:'palm',radius:.05}]}
  const s=make(cfg)
  try {
    for(let i=0;i<24;i++) {
      const f=s.step({...time(i,24),actors:[{id:'a',joints:{palm}}],
        events:i===0?[{type:'rigid.grab',body:'prop',proxy:'tip'}]:i===23?[{type:'rigid.release',body:'prop'}]:[]})
      if(i===23) {
        const event=f.events.find(x=>x.type==='rigid.released')
        assert.ok(event)
        return {drift:dot(up,event.position),releaseSpeed:dot(up,event.velocity)}
      }
    }
  } finally{s.dispose()}
}
for(const [hz,heading,mass] of [[120,0,1.2],[240,.71,.35],[144,-.3,4.5]]){
  compare('hold',{hz,heading,mass},make=>carry(make,{hz,heading,mass}))
}

const dest=resolve(home,'review')
mkdirSync(dest,{recursive:true})
writeFileSync(resolve(dest,'families.json'),JSON.stringify(results,null,2))
for(const {name,params,after} of results) {
  if(name==='fall'){
    assert.equal(after.fallen,params.count)
    assert.ok(after.substepDepth<params.thickness*.1)
    assert.ok(after.links.every((l,i)=>l.impact!==null&&(!i||l.impact>after.links[i-1].impact)))
  }else if(name==='platform'){
    assert.ok(after.request<1e-5)
    assert.equal(after.limits,0)
  }else {
    assert.ok(Math.abs(after.releaseSpeed)<.001&&Math.abs(after.drift)<.0001)
  }
}
