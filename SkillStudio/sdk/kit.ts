import type {Skill,Contact,Entity,Point,Status,Frame} from './model.js'
import type {Runtime} from './runtime.js'
import {actionDuration,timeline} from './document.js'
import {chainTime,approach,meleeGap} from './combat.js'
import {planTraversal} from './traverse.js'
import {validateEdges,type GraphEdge} from './graph.js'
import {behaviorSchema,type Behavior} from './behavior.js'
import {sampleMovement,sampleKinematics,type Movement} from './movement.js'
export {validateEdges,type GraphEdge} from './graph.js'

export type BlockReason='cooldown'|'frozen'|'silenced'|'rooted'|'occupied'
export interface Applied extends Status { owner:number; mark:string }
export interface ActionState { speed:number; blocked?:BlockReason }
export interface Cast {
  index:number;skill:Skill;start:number;span:number;passive:boolean
  origins:Point[];contacts:Contact[];actors:Entity[]; aim:Point
  /** Behavior-only nodes are timed layers. They never own the actor's gesture. */
  behavior?:Behavior;targets?:number[]
}
export interface Layer {cast:Cast;time:number;frame:Frame}
interface Event extends Contact { cast:Cast }
export interface Sequence {
  casts:Cast[]; last:number;span:number; reason:string
  sample:(time:number)=>{layers:Layer[];contacts:Contact[];statuses:Applied[];motion:NonNullable<Frame['motion']>;actor?:Cast}
}
export function actionState(states:Status[],id:number,now:number):ActionState{
  const active=states.filter(x=>x.target===id&&x.active&&x.start<=now&&x.end>now)
  const has=(e:Skill['effect'])=>active.some(x=>x.effect===e)
  const blocked=has('freeze')?'frozen':has('silence')?'silenced':undefined
  const speed=has('freeze')||has('root')?0:(has('slow')?.5:1)*(has('haste')?1.5:1)
  return {speed,blocked}
}

export function checkCast(s:Skill,caster:number,time:number,casts:Cast[],states:Status[]):BlockReason|undefined{
  const control=actionState(states,caster,time)
  if(control.blocked&&!(control.blocked==='silenced'&&s.melee?.kind==='basic'))return control.blocked
  if(casts.some(c=>c.start<=time&&c.skill.id===s.id&&time+1e-8<c.start+c.skill.cooldown))return 'cooldown'
  const previous=casts.findLast(c=>c.start<=time&&!c.passive)
  if(previous&&time+1e-8<previous.start+chainTime(previous.skill,s))return 'occupied'
}

/** Marks are scoped to a target. Distinct skills share layers only when they name the same mark. */
function accumulated(events:Event[],now:number){
  const byKey=new Map<string,Applied>(),activated=new Map<number,number>()
  for(const e of events){
    if(e.time>now+1e-9)break
    const s=e.cast.skill
    if(e.immune||e.target<0||s.effect==='none')continue
    const mark=s.mark?'m/'+s.mark:'s/'+s.id
    const key=e.target+'|'+mark
    const old=byKey.get(key),prev=old&&old.end>e.time?old:undefined
    const stacks=Math.min(s.stacks,(prev?.stacks??0)+1),active=stacks>=s.stacks
    const start=prev&&active===prev.active&&s.effect===prev.effect?prev.start:e.time
    byKey.set(key,{target:e.target,mark,effect:s.effect,start,end:e.time+s.duration,stacks,active,owner:e.cast.index})
    if(active&&!activated.has(e.cast.index))activated.set(e.cast.index,e.time)
  }
  return {statuses:[...byKey.values()].filter(v=>v.end>now),activated}
}

export interface Attachment {origins:Point[];aim:Point}
interface MoveLayer {
  move:Movement;actors:Entity[];aim:Point;start:number;targets:number[]
  landing:ReturnType<typeof sampleKinematics>
}
/** 人物的脚底轨迹跨施放连续。以事件和状态到期为积分边界，单独存储已走路程供回拖。 */
function compileMovement(entities:Entity[],release:number,events:Event[],moves:MoveLayer[]){
  const samplers=entities.map(a=>{
    const v=a.velocity,speed=Math.hypot(v.x,v.y,v.z)
    const relevant=speed?events.filter(e=>e.target===a.id&&!e.immune&&e.cast.skill.effect!=='none'):[]
    const forced=speed?moves.filter(m=>m.targets.includes(a.id)):[]
    const times=[...new Set([...relevant.flatMap(e=>[e.time,e.time+e.cast.skill.duration]),
      ...forced.flatMap(m=>[m.start,m.start+m.move.duration])])].sort((a,b)=>a-b)
    const segments=[{at:0,integral:0,scale:1}]
    for(const t of times){
      const prev=segments[segments.length-1]
      const scale=forced.some(m=>t>=m.start&&t<m.start+m.move.duration)?
        0:actionState(accumulated(relevant,t).statuses,a.id,t).speed
      if(scale===prev.scale)continue
      segments.push({at:t,integral:prev.integral+(t-prev.at)*prev.scale,scale})
    }
    return (time:number)=>{
      const s=segments.findLast(x=>x.at<=time+1e-9)??segments[0]
      const distance=s.integral+(time-s.at)*s.scale
      const dt=distance-release
      return {target:a.id,distance:speed*distance,velocity:{x:v.x*s.scale,y:v.y*s.scale,z:v.z*s.scale},
        pos:{x:a.pos.x+dt*v.x,y:a.pos.y+dt*v.y,z:a.pos.z+dt*v.z}}
    }
  })
  const index=new Map(entities.map((a,i)=>[a.id,i]))
  return (time:number)=>{
    const result=samplers.map(at=>at(time))
    // Suspend ordinary walking during forced travel. Sum displacements relative
    // to each cue's own snapshot, so concurrent lift and push can coexist.
    for(const {move,actors,aim,start,targets,landing} of moves){
      if(time+1e-9<start)continue
      const poses=time>=start+move.duration?landing:sampleKinematics(move,actors,aim,start,time,targets)
      for(const step of poses){
        const i=index.get(step.id)!,origin=actors[i].pos,state=result[i]
        for(const k of ['x','y','z'] as const){
          state.pos[k]+=step.pos[k]-origin[k]
          state.velocity[k]+=step.velocity[k]
        }
        state.distance+=step.distance
      }
    }
    return result
  }
}
/** Produce a seekable preview. Omit edges for legacy skill.link traversal.
 * Supplying an array (including []) makes it the only source of connections.
 * The host supplies release poses, never raw bone names. For behavior layers,
 * bind receives the start snapshot, and may supply just aim with origins:[].
 * For ordinary skills the snapshot is taken at release, including prior travel.
 * A start edge requests a child at the accepted parent's start + wait seconds.
 * Active children still wait for the actor to become available. */
export function buildSequence(engine:Runtime,skills:Skill[],first:string,entities:Entity[],
  bind:(s:Skill,start:number,actors:Entity[],passive:boolean)=>Attachment,edges?:GraphEdge[],
  behaviors?:Record<string,Behavior>):Sequence{
  if(!entities.length)throw Error('没有施法者')
  if(edges!==undefined)validateEdges(skills,edges)
  const casts:Cast[]=[],events:Event[]=[],moves:MoveLayer[]=[]
  let reason='',span=0,lastActive:Cast|undefined
  const idx=new Map(skills.map(s=>[s.id,s]))
  const cues=new Map<string,Behavior>()
  for(const [id,behavior] of Object.entries(behaviors??{})){
    if(!idx.has(id))throw Error('行为引用了不存在的技能')
    const parsed=behaviorSchema.safeParse(behavior)
    if(!parsed.success)throw Error('请检查行为参数')
    cues.set(id,parsed.data)
  }
  const inherited=new Map<number,number[]>()
  const visited=new Set<string>()
  const caster=entities[0]
  const firstRelease=cues.has(first)?0:idx.get(first)?.release??0
  let movement=compileMovement(entities,firstRelease,events,moves)
  const anchor=movement(0)[0].pos
  const pending:{edge:GraphEdge;owner:number;trigger?:number}[]=[]
  const followed=new Set<number>()
  type Request={id:string;start:number;passive:boolean;owner:number;triggerAt:number;reserved?:Cast;pulse?:number}
  const releases:(Request&{at:number;reserved:Cast})[]=[]
  const repeatedArea=(s:Skill)=>(s.pattern==='field'||s.pattern==='sweep')&&
    s.interval>0&&s.count>1&&s.count<=32&&Number.isInteger(s.count)
  function schedule(request:Request,cast:Cast,pulse=0){
    const at=cast.start+(cast.skill.release+pulse*cast.skill.interval)
    releases.push({...request,reserved:cast,pulse,at})
    releases.sort((a,b)=>a.at-b.at||a.reserved.index-b.reserved.index)
  }
  function snapshotAt(at:number){
    const snapshot=movement(at)
    return entities.map((a,i)=>({...a,pos:snapshot[i].pos,velocity:snapshot[i].velocity}))
  }
  function record(cast:Cast,contacts:Contact[]){
    for(const c of contacts)events.push({...c,time:c.time+cast.start,cast})
    events.sort((a,b)=>a.time-b.time||a.cast.index-b.cast.index||a.shot-b.shot||a.target-b.target)
    movement=compileMovement(entities,firstRelease,events,moves)
  }
  // Range checks occur at each pulse, not at the initial wind-up. Keep the
  // sector's release direction while translating its centre with the caster.
  function pulseContacts(cast:Cast,shot:number){
    const {skill,origins,aim}=cast
    const time=skill.release+shot*skill.interval
    const actors=shot?snapshotAt(cast.start+time):cast.actors
    const from=cast.actors[0].pos,to=actors[0].pos
    const heading={x:aim.x+(to.x-from.x),y:aim.y,z:aim.z+(to.z-from.z)}
    return engine.sample({...skill,count:1},actors,skill.release,origins[0],heading,origins)
      .contacts.map(c=>({...c,time,shot}))
  }
  // Compare actual start times. A delayed active cast must not prevent an
  // earlier passive branch (or any of its children) from firing in between.
  function next():Request|undefined{
    let chosen=-1,start=Infinity,due=Infinity
    let activated:Map<number,number>|undefined
    for(const [i,item] of pending.entries()){
      const {edge,owner}=item
      // A concurrent cast can supply the extra stack needed by an earlier
      // cast's later shots. Reconsider unfired activation edges after each cast.
      const at=edge.when==='active'?
        (activated??=accumulated(events,Infinity).activated).get(owner):item.trigger
      if(at===undefined)continue
      const request=at+edge.wait
      const behavior=cues.has(edge.to)
      const freeAt=lastActive?lastActive.start+chainTime(lastActive.skill,idx.get(edge.to)):0
      const earliest=behavior||edge.passive?request:Math.max(request,freeAt)
      if(earliest<start||earliest===start&&request<due){
        chosen=i;start=earliest;due=request
      }
    }
    // Reserve an actor at wind-up, but only sample its sockets when release
    // arrives. Another branch can move the actor in the intervening time.
    const release=releases[0]
    if(release&&release.at<=start)return releases.shift()
    if(chosen<0){
      if(!reason&&pending.some(item=>!followed.has(item.owner)))reason='未满足下一招的触发条件'
      return
    }
    const [{edge,owner}]=pending.splice(chosen,1)
    followed.add(owner)
    return {id:edge.to,start,passive:edge.passive||cues.has(edge.to),owner,triggerAt:due-edge.wait}
  }
  let request:Request|undefined={id:first,start:0,passive:cues.has(first),owner:-1,triggerAt:0}
  while(request?.id){
    const {id,start,passive,reserved}=request
    if(!reserved&&visited.has(id)){reason='已完成一轮循环';break}
    const skill=idx.get(id)
    if(!skill)throw Error('组合引用了不存在的技能')
    if(reserved&&request.pulse){
      const shot=request.pulse
      const contacts=pulseContacts(reserved,shot)
      reserved.contacts.push(...contacts)
      record(reserved,contacts)
      const last=shot+1===skill.count
      const touched=reserved.contacts.find(e=>e.target!==-1&&!e.immune)
      for(const item of pending){
        if(item.owner!==reserved.index)continue
        if(item.edge.when==='contact'&&touched)item.trigger=start+touched.time
        if(item.edge.when==='miss'&&last&&!touched)item.trigger=start+(skill.release+shot*skill.interval)
      }
      if(!last)schedule(request,reserved,shot+1)
      request=next()
      continue
    }
    if(!reserved&&!passive){
      const active=accumulated(events,start).statuses
      const block=checkCast(skill,caster.id,start,casts,active)
      if(block){
        reason={frozen:'冰冻中',silenced:'沉默中',cooldown:'冷却中',occupied:'上一招尚未结束',rooted:'定身中'}[block]
        request=next()
        continue
      }
    }
    const behavior=cues.get(id)
    const cast:Cast=reserved??{index:casts.length,skill,start,span:0,passive,contacts:[],actors:[],aim:caster.pos,origins:[]}
    const outgoing:GraphEdge[]=edges===undefined?
      (skill.link?[{...skill.link,from:id,to:skill.link.next}]:[]):edges.filter(e=>e.from===id)
    // 只把出手前到期的分支提前登记。同刻或更晚的分支仍按原出手顺序和边序排队。
    const beforeRelease=(e:GraphEdge)=>!behavior&&e.when==='start'&&e.wait<skill.release
    if(!reserved){
      visited.add(id)
      casts.push(cast)
      if(!passive)lastActive=cast
      for(const edge of outgoing)if(beforeRelease(edge))pending.push({edge,owner:cast.index,trigger:start})
      if(!behavior&&(pending.length||releases.length)){
        schedule(request,cast)
        request=next()
        continue
      }
    }
    const actors=snapshotAt(start+(behavior?0:skill.release))
    const {origins,aim:target}=bind(skill,start,actors,passive)
    const follow=behavior?.kind==='dash'&&outgoing.find(e=>e.when==='finish'&&!e.passive&&idx.get(e.to)?.melee)
    const travel=behavior?.kind==='dash'?behavior.travel:undefined
    const aim=travel&&behavior?.kind==='dash'?planTraversal(actors,target,travel,behavior.distance,anchor,
      follow?foe=>meleeGap(actors[0],foe,idx.get(follow.to)!):undefined):
      follow?approach(actors,idx.get(follow.to)!)??target:target
    cast.actors=actors;cast.aim=aim;cast.origins=origins
    let contactAt:number|undefined,missAt=start
    if(behavior){
      cast.behavior=behavior
      // Leave a short landing effect without delaying finish or travel itself.
      cast.span=behavior.duration+('distance' in behavior?behavior.kind==='blink'?.32:.2:0)
      if(!origins.length)cast.origins=[{...actors[0].pos}]
      const {owner,triggerAt}=request
      const parent=casts[owner]
      // Resolve the target set at the triggering event, not at the later end
      // of the flight. Delay and shield layers carry that selection forward.
      const hits=parent?.behavior?inherited.get(owner):parent&&[...new Set(parent.contacts
        .filter(c=>!c.immune&&c.time+parent.start<=triggerAt+1e-9&&
          actors.some(a=>a.id===c.target&&a.team!==caster.team&&!a.immune))
        .map(c=>c.target))]
      if('distance' in behavior){
        const stationary=travel&&Math.hypot(aim.x-actors[0].pos.x,aim.z-actors[0].pos.z)<1e-7
        const targets=stationary?[]:sampleMovement(behavior,actors,aim,start,start,hits).map(a=>a.id)
        cast.targets=targets
        if(targets.length)moves.push({move:behavior,actors,aim,start,targets,
          landing:sampleKinematics(behavior,actors,aim,start,start+behavior.duration,targets)})
      }else cast.targets=behavior.kind==='shield'?[caster.id]:[]
      // An empty hit list denotes a genuine miss. A standalone timer carries
      // no selection, so its first targetable behavior can still pick a foe.
      if(behavior.kind==='push'||behavior.kind==='launch')inherited.set(cast.index,cast.targets)
      else if(hits!==undefined)inherited.set(cast.index,hits)
      if(cast.targets.length)contactAt=start
    }else{
      if(!origins.length)throw Error('缺少出手挂点')
      const firstPoint=origins[0]
      const estimate=timeline(skill,actors,aim,firstPoint)
      const extra=skill.pattern==='sweep'||skill.pattern==='field'?0:Math.max(...origins.map(o=>Math.hypot(o.x-firstPoint.x,o.y-firstPoint.y,o.z-firstPoint.z)))*(skill.path==='return'?2:1)/skill.speed
      if(repeatedArea(skill)){
        cast.contacts=pulseContacts(cast,0)
        schedule(request,cast,1)
      }else cast.contacts=engine.sample(skill,actors,estimate.span+extra,firstPoint,aim,origins).contacts
      const main=cast.contacts.filter(c=>!c.secondary)
      const all=new Set(main.map(e=>e.shot)).size===skill.count
      cast.span=skill.pattern==='sweep'||skill.pattern==='field'?estimate.span:all&&skill.path!=='return'&&skill.path!=='orbit'?
        Math.max(actionDuration(skill),Math.max(...main.map(c=>c.time))+Math.max(1.1,skill.trail,skill.effect==='none'?0:skill.duration))+.35:estimate.span+extra
      const touched=cast.contacts.find(e=>e.target!==-1&&!e.immune)
      if(touched)contactAt=start+touched.time
      missAt=start+estimate.last+extra
    }
    span=Math.max(span,start+cast.span)
    record(cast,cast.contacts)
    for(const edge of outgoing){
      if(beforeRelease(edge))continue
      let trigger:number|undefined
      switch(edge.when){
        case 'start':trigger=start;break
        case 'release':trigger=start+(behavior?0:skill.release);break
        case 'contact':trigger=contactAt;break
        case 'finish':trigger=start+(behavior?.duration??(edge.passive||cues.has(edge.to)?actionDuration(skill):chainTime(skill,idx.get(edge.to))));break
        case 'miss':if(contactAt===undefined&&(behavior||!repeatedArea(skill)))trigger=missAt;break
        case 'active':break // Recomputed by next() using all scheduled contacts.
      }
      pending.push({edge,owner:cast.index,trigger})
    }
    request=next()
  }
  const sample=(time:number)=>{
    const layers:Layer[]=[],states=accumulated(events,time).statuses,motion=movement(time)
    let actor:Cast|undefined
    for(const cast of casts){
      // 3/30 + 6/30 可能略大于 9/30，和接触、位移共用边界精度。
      if(time+1e-9<cast.start)continue
      const t=Math.max(0,time-cast.start)
      if(!cast.passive)actor=cast
      if(t>cast.span)continue
      if(cast.behavior){
        layers.push({cast,time:t,frame:{shots:[],tails:[],contacts:[],statuses:[]}})
        continue
      }
      const {skill,actors,aim,origins}=cast
      const frame:Frame=repeatedArea(skill)?
        {shots:[],tails:[],contacts:cast.contacts.filter(c=>c.time<=t+1e-9),statuses:[],motion}:
        engine.sample(skill,actors,t,origins[0],aim,origins)
      frame.statuses=states.filter(s=>s.owner===cast.index).map(s=>({...s,start:s.start-cast.start,end:s.end-cast.start}))
      layers.push({cast,time:t,frame})
    }
    const contacts=events.filter(e=>e.time<=time+1e-9).map(({cast,...e})=>({...e,shot:cast.index*32+e.shot}))
    return {actor,layers,contacts,statuses:states,motion}
  }
  return {casts,span:Math.ceil(span*10)/10,last:events.at(-1)?.time??0,reason,sample}
}
