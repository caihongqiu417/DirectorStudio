import R from '@dimforge/rapier3d-compat'
import {createBody} from './physics/rigid/bodies.mjs'
import {material} from './physics/cloth/material.mjs'
import {validate as checkCloth} from './physics/cloth/stage.mjs'
import {validate as checkTake} from './npc/sdk/stage.mjs'
import {projectSchema,emptyProject,createSkill,actionDuration,timeline as timing} from './skill/sdk/document.js'
import {approach} from './skill/sdk/combat.js'
import {createRuntime} from './skill/sdk/runtime.js'

let ready
const zero=()=>({x:0,y:0,z:0})
const point=({x,y=0,z})=>{
  if(![x,y,z].every(Number.isFinite)) throw Error('需要有效的角色世界坐标')
  return {x,y,z}
}
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const mix=(a,b,u)=>({x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,z:a.z+(b.z-a.z)*u})
const positive=n=>Number.isFinite(n)&&n>0
async function data(v){
  if(v==null)return
  if(v instanceof Blob)v=await v.arrayBuffer()
  if(v instanceof ArrayBuffer||ArrayBuffer.isView(v))v=new TextDecoder().decode(v)
  return typeof v==='string'?JSON.parse(v.replace(/^\uFEFF/,'')):v
}
async function wasmBytes(wasm) {
  if(wasm instanceof Blob)return wasm.arrayBuffer()
  if(wasm instanceof ArrayBuffer||ArrayBuffer.isView(wasm))return wasm
  const url=wasm??new URL('./runtime.wasm',import.meta.url)
  if(url.protocol==='file:'){
    const {readFile}=await import('node:fs/promises')
    return readFile(url)
  }
  const response=await fetch(url)
  if(!response.ok)throw Error('技能内核加载失败 '+response.status)
  return response.arrayBuffer()
}
function properties(physics,timeline){
  if(physics?.format==='cine/take@1'){timeline??=physics;physics=undefined}
  const shots=physics?checkCloth(physics).shots:[]
  if(timeline&&timeline.format!=='cine/take@1')throw Error('物理镜头需要 cine/take@1')
  const systems=timeline?.systems
  const rigid=systems?.rigid?.bodies?.find(b=>positive(b.mass)&&(!b.mode||b.mode==='dynamic'))
  const cloth=systems?.cloth?.items?.[0]
  const lift=shots.find(s=>s.type==='lift'&&s.enabled)
  const panel=shots.find(s=>s.type==='panel')
  let mass=.21,damping=2.6,source='默认响应'
  if(rigid){
    mass=rigid.mass
    damping=rigid.linearDamping??panel?.damping??.03
    source='刚体 '+rigid.id
  }else if(cloth){
    // The same lumped mass calculation as the cloth solver, before pinning.
    const mat=material({...cloth,pins:[]})
    mass=mat.inv.reduce((sum,inv)=>sum+1/inv,0)
    damping=panel?.damping??mat.damping
    source=(mat.kind==='rope'?'绳索 ':'布料 ')+mat.id
  }else if(shots.length){
    mass=lift?.mass??mass
    damping=panel?.damping??damping
    source=lift?'提物质量 · 扫布阻尼':'扫布阻尼'
  }
  if(!positive(mass)||mass<1e-6||!Number.isFinite(damping)||damping<0)throw Error('请检查质量和阻尼参数')
  const label=source+' · '+Number(mass.toFixed(3))+' kg · '+Number(damping.toFixed(2))+' s⁻¹'
  return {mass,damping,label}
}
function vector(dir){
  const d=Math.hypot(dir.x,dir.z)
  if(!positive(d))return {x:0,y:0,z:1}
  return {x:dir.x/d,y:(dir.y??0)/d,z:dir.z/d}
}
function facing(origin,q,dir){
  const x=q.x-origin.x,z=q.z-origin.z
  return (dir.x*x+dir.z*z)/(Math.hypot(x,z)||1)
}

/** The host supplies current foot positions. Write returned positions back
 * before the next step. Position units are metres, dt is in seconds. */
export async function createPlayRuntime(options={}){
  const {canMove=()=>true,canHit}=options
  const [file,npc,cloth,timeline,wasm]=await Promise.all([
    data(options.skill),data(options.npc),data(options.physics),data(options.timeline),wasmBytes(options.wasm)
  ])
  const doc=projectSchema.parse(file??emptyProject())
  const take=npc&&checkTake(npc)
  const cast=take?.cast??[{id:'player',name:'主角'},{id:'guest',name:'同伴'}]
  const playerId=cast[0].id
  const specs=doc.skills.length?doc.skills:[createSkill('流光','starter')]
  const skills=specs.map(s=>({...s,reach:s.pattern==='sweep'||s.pattern==='field'?s.area:s.range,
    effectDuration:s.duration,duration:actionDuration(s)}))
  // An explicitly empty graph disables legacy per-skill links.
  const edges=doc.graph?.edges??specs.flatMap(s=>s.link?[{...s.link,from:s.id,to:s.link.next}]:[])
  function nextSkill(id,outcome) {
    const conditions=typeof outcome==='string'?[outcome==='hit'?'contact':outcome]:
      typeof outcome?.hit==='boolean'?[...(outcome.active?['active']:[]),outcome.hit?'contact':'miss','finish']:[]
    for(const when of conditions){
      let chosen
      for(const edge of edges){
        if(edge.from!==id||edge.when!==when)continue
        if(!chosen||edge.wait<chosen.wait)chosen=edge
      }
      if(chosen)return {id:chosen.to,delay:chosen.wait,when,
        passive:chosen.passive||Object.hasOwn(doc.graph?.behaviors??{},chosen.to)}
    }
    return null
  }
  const physics=properties(cloth,timeline)
  const [runtime]=await Promise.all([createRuntime(wasm),ready??=R.init()])
  const world=new R.World(zero())
  const bodies=new Map(),colliders=new Map(),cooldowns=new Map()
  let dead=false,active,live=[],serial=0,lastId
  function bodyFor(target){
    if(!bodies.has(target.id)){
      const handle=createBody(R,world,{id:target.id,mode:'dynamic',mass:physics.mass,
        linearDamping:physics.damping,position:[target.x,target.y??0,target.z],
        shape:{type:'sphere',radius:target.radius??.34}},colliders)
      const body=world.getRigidBody(handle)
      body.setEnabledTranslations(true,false,true,true)
      body.lockRotations(true,true)
      bodies.set(target.id,body)
    }
    const body=bodies.get(target.id)
    body.setTranslation(point(target),true)
    return body
  }
  function move(from,to,id){
    const steps=Math.max(1,Math.ceil(dist(from,to)/.09))
    let p=from
    for(let i=1;i<=steps;i++){
      const next=mix(from,to,i/steps)
      const allowed=canMove({...p},{...next},id)
      if(!allowed)return {pos:p,blocked:true}
      p=typeof allowed==='object'?point({...next,...allowed}):next
    }
    return {pos:p,blocked:false}
  }
  function entity(actor,index){
    const template=doc.actors[index]??doc.actors[1]
    const team=index===0?0:actor.team??1
    return {id:index+1,team,pos:point(actor),velocity:zero(),
      height:actor.height??template?.height??1.7,radius:actor.radius??template?.radius??.4,
      immune:Boolean(actor.immune??template?.immune)}
  }
  function start(id,dir,player,targets){
    const index=specs.findIndex(s=>s.id===id)
    if(index===-1)throw Error('技能不在当前工程 '+id)
    const s=specs[index],direction=vector(dir),duration=skills[index].duration
    const cast={s,direction,duration,time:0,serial:++serial,seen:new Set(),start:point(player),
      segments:new Map(),blocked:new Set(),triggered:new Set(),struck:new Map()}
    if(s.melee){
      const candidates=targets.filter(t=>facing(player,t,direction)>.72)
      const goal=approach([entity(player,0),...candidates.map((q,i)=>entity(q,i+1))],s)
      // Limit the closing step by the available lead time, never by extending the hit area.
      if(goal){
        const d=dist(player,goal)
        cast.stride=mix(player,goal,Math.min(1,5*s.release/(d||1)))
      }
    }
    live.push(cast)
    lastId=id
    cooldowns.set(id,Math.max(duration,s.cooldown))
    active=cast
  }
  function release(cast,player,targets){
    const {s,direction:dir}=cast
    const caster=entity(player,0)
    const origin={...caster.pos,y:caster.pos.y+caster.height*.61}
    const local=s.pattern==='sweep'||s.pattern==='field'
    // Free aiming excludes actors outside the facing cone from automatic target selection.
    const candidates=targets.filter(q=>{
      if(local)return true
      const d=dist(q,player)
      const dot=facing(player,q,dir)
      const lateral=Math.abs((q.x-player.x)*dir.z-(q.z-player.z)*dir.x)
      if(dot<=0||lateral>Math.max((q.radius??.4)+s.radius,d*.25))return false
      if(!dir.y)return true
      const y=origin.y+dir.y*d
      return y>=q.y-s.radius&&y<=q.y+(q.height??1.7)+s.radius
    })
    cast.ids=candidates.map(t=>t.id)
    const entities=[caster,...candidates.map(q=>entity(q,targets.indexOf(q)+1))]
    cast.lookup=new Map(entities.slice(1).map((e,i)=>[e.id,cast.ids[i]]))
    const aim={x:origin.x+s.range*dir.x,y:origin.y+s.range*dir.y,z:origin.z+s.range*dir.z}
    if(s.zone)cast.s={...s,zone:aim}
    const span=timing(cast.s,entities,aim,origin)
    Object.assign(cast,{entities,origin,aim,local,last:span.last,end:Math.max(cast.duration,span.last+Math.max(s.trail,.05))})
  }
  function clear(from,to,id) {
    if(!canHit)return true
    if(from.x===to.x&&from.y===to.y&&from.z===to.z)return true
    return !!canHit({...from},{...to},id??null)
  }
  // A blocked projectile stays blocked even if the obstruction later disappears.
  // Keep separate segment histories for simultaneous shots and later casts.
  function trace(cast,shot,to,id){
    if(cast.blocked.has(shot))return false
    const from=cast.segments.get(shot)??cast.origin
    if(!clear(from,to,id)){
      cast.blocked.add(shot)
      return false
    }
    cast.segments.set(shot,to)
    return true
  }
  function advance(dt,input,events,triggers){
    let player=point(input.player)
    const targets=input.targets.map(t=>({...t,...point(t)}))
    const byId=new Map(targets.map(t=>[t.id,t]))
    if(byId.size!==targets.length||byId.size>63)throw Error('目标编号需唯一且不超过 63 位')
    for(const [id,body] of bodies)if(!byId.has(id)){
      colliders.delete(body.collider(0).handle)
      world.removeRigidBody(body)
      bodies.delete(id)
    }
    for(const target of targets)bodyFor(target)
    for(const [id,time] of cooldowns)cooldowns.set(id,Math.max(0,time-dt))
    if(input.cast&&!active&&!(cooldowns.get(input.cast)>1e-8))
      start(input.cast,input.direction??{x:0,z:1},player,targets)
    const shots=[]
    for(const cast of live){
      const {s,direction:dir}=cast
      const before=cast.time
      cast.time+=dt
      if(cast.stride&&before<s.release){
        const ease=t=>{const u=Math.min(1,t/s.release);return u*u*(3-2*u)}
        const u=ease(cast.time)-ease(before)
        const dest={x:player.x+(cast.stride.x-cast.start.x)*u,y:player.y,z:player.z+(cast.stride.z-cast.start.z)*u}
        player=move(player,dest,input.player.id??playerId).pos
      }
      const trigger=(when,time)=>{
        if(cast.triggered.has(when))return
        cast.triggered.add(when)
        triggers.push({skillId:s.id,serial:cast.serial,when,time})
      }
      trigger('start',0)
      if(cast.time+1e-9<s.release)continue
      if(!cast.entities){
        release(cast,player,targets)
        trigger('release',s.release)
      }
      const state=runtime.sample(cast.s,cast.entities,Math.max(cast.time,s.release),cast.origin,cast.aim)
      for(const c of state.contacts){
        const id=cast.lookup.get(c.target),q=byId.get(id),key=c.shot+'/'+c.target
        if(cast.seen.has(key))continue
        cast.seen.add(key)
        // A flight may end between two samples, without a final visible shot.
        // Secondary contacts spread from the impact rather than extending the path.
        if(!cast.local&&!c.secondary&&!trace(cast,c.shot,c.pos,id))continue
        if(!q||c.immune||cast.blocked.has(c.shot))continue
        const center={x:q.x,y:q.y+(q.height??cast.entities.find(a=>a.id===c.target)?.height??1.7)*.55,z:q.z}
        const from=cast.local?cast.origin:cast.segments.get(c.shot)??cast.origin
        if(!clear(from,center,id))continue
        const reach=(q.radius??.4)+s.radius+(c.secondary?s.area:0)
        if(dist(q,c.pos)>reach+.05||c.pos.y<q.y-reach||c.pos.y>q.y+(q.height??1.7)+reach)continue
        const impulse=s.power*1.05
        const angle=dist(cast.origin,q)>1e-5?vector({x:q.x-cast.origin.x,z:q.z-cast.origin.z}):dir
        const body=bodies.get(id)
        body.applyImpulse({x:angle.x*impulse,y:0,z:angle.z*impulse},true)
        // A very light imported prop can have less than a gram of mass.
        // Bound the animated actor's travel to 8 m/s before testing walkable segments.
        const velocity=body.linvel(),speed=Math.hypot(velocity.x,velocity.z)
        if(speed>8)body.setLinvel({x:velocity.x*8/speed,y:0,z:velocity.z*8/speed},true)
        trigger('contact',c.time)
        const marks=(cast.struck.get(c.target)??[]).filter(t=>t+s.duration>c.time)
        marks.push(c.time)
        cast.struck.set(c.target,marks)
        if(s.effect!=='none'&&marks.length>=s.stacks&&state.statuses.some(v=>v.target===c.target&&v.active))
          trigger('active',c.time)
        events.push({...c.pos,id,skillId:s.id,shot:c.shot,time:c.time,color:s.color,accent:s.accent,
          impulse,effect:s.effect,effectDuration:s.duration,secondary:!!c.secondary})
      }
      for(const [list,tail] of [[state.shots,false],[state.tails??[],true]])for(const shot of list){
        if(!trace(cast,shot.id,shot.pos,cast.lookup.get(shot.target)))continue
        shots.push({...shot.pos,id:cast.serial+'-'+shot.id,skillId:s.id,trail:shot.trail,tail,
          progress:shot.progress,color:s.color,accent:s.accent,radius:s.radius,size:s.size})
      }
      if(!cast.triggered.has('contact')&&(cast.time+1e-9>=cast.last||cast.blocked.size===s.count))
        trigger('miss',Math.min(cast.time,cast.last))
      if(cast.time+1e-9>=cast.duration)trigger('finish',cast.duration)
    }
    live=live.filter(c=>c.end===undefined||c.time<c.end)
    if(active&&active.time+1e-9>=active.duration)active=undefined
    if(dt>0&&targets.length){
      world.timestep=dt
      world.step()
      for(const q of targets){
        const body=bodies.get(q.id)
        const raw=body.translation(),origin=point(q)
        const projected=move(origin,{x:raw.x,y:q.y,z:raw.z},q.id)
        if(projected.blocked)body.setLinvel(zero(),true)
        const v=body.linvel()
        Object.assign(q,projected.pos,{vx:v.x,vz:v.z,blocked:projected.blocked})
      }
    }
    return {player:{...input.player,...player},targets,shots,hits:events,triggers,
      cooldown:Math.max(0,active?active.duration-active.time:0,cooldowns.get(input.cast??lastId)??0),
      castId:active?.s.id??null,elapsed:active?.time??0,duration:active?.duration??0}
  }
  function step(dt,input){
    if(dead)throw Error('已释放的演出不能继续采样')
    if(!Number.isFinite(dt)||dt<0||dt>1)throw Error('dt 需要 0 至 1 秒')
    const steps=Math.max(1,Math.ceil(dt*60)),events=[],triggers=[]
    let result
    for(let i=0;i<steps;i++){
      result=advance(dt/steps,input,events,triggers)
      if(i+1<steps)input={...input,player:result.player,targets:result.targets,cast:undefined}
    }
    return result
  }
  function reset(){
    if(dead)return
    for(const body of bodies.values())world.removeRigidBody(body)
    bodies.clear();colliders.clear();cooldowns.clear()
    live=[];active=undefined;serial=0;lastId=undefined
  }
  function dispose(){if(!dead){reset();world.free();dead=true}}
  return {skills,cast,physics,nextSkill,step,reset,dispose}
}
export {createLocomotion} from './physics/actors/locomotion/index.mjs'
export {createStance} from './physics/actors/stance/index.mjs'
export {createWind} from './physics/environment/wind/index.mjs'
export {createField} from './physics/environment/field/index.mjs'
export {createFoley} from './physics/environment/foley/index.mjs'
export {createGroundprint} from './physics/environment/groundprint/index.mjs'
export {createCanopy} from './physics/environment/canopy/index.mjs'
export {createResponses,interactionSettings,contactMaterial} from './physics/environment/response/index.mjs'
