import {actionDuration,projectSchema,type Project} from './document.js'
import {buildSequence,checkCast,type Attachment,type BlockReason,type Cast,type Sequence} from './kit.js'
import {chainTime} from './combat.js'
import type {Runtime} from './runtime.js'
import type {Entity,Skill,Status} from './model.js'

type Slot=NonNullable<Project['slots']>[number]
/** id 是本次按下的唯一编号，at 是与 advance 共用的单调时钟秒数。 */
export interface Press {id:string;slotId:string;at:number}
export interface InputQueueOptions {
  bufferSeconds?:number
  cooldownBy?:'slot'|'entry'
  /** 与 SDK 一致，实体快照在普通技能首发时取，行为节点在起势时取。 */
  actorsAt?:(seconds:number)=>readonly Entity[]
  bind?:(skill:Skill,absoluteStart:number,actors:Entity[],passive:boolean)=>Attachment
  /** 全局秒数。跳过多帧也会在按下和兑现的实际时刻查询。 */
  statesAt?:(seconds:number)=>readonly Status[]
}
export interface Window {
  open:number
  end:number
  previous?:string
  cooldownUntil:number
}
export interface Playback {
  id:string
  slotId:string
  entry:string
  start:number
  sequence:Sequence
}
type Receipt={input:Readonly<Press>;at:number;entry:string}
export type Decision=Receipt&(
  | {kind:'buffered';due:number}
  | {kind:'rejected';reason:BlockReason|'tooEarly'|'replaced'|'rebound'|'windowChanged'|'failed'|'capacity';detail?:string}
  | {kind:'started';mode:'start'|'chain';play:Playback;cooldownUntil:number;retained?:Playback}
)
export type EnqueueResult='queued'|'duplicate'|'late'|'unbound'|'full'
type Request={input:Press;entry:string}
type Waiting=Request&{due:number;anchor?:Cast}
type Run={play:Playback;project:Project;actors:Entity[]}
const eps=1e-8
// 对派生的时间边界取纳秒精度，避免 0.2 + 0.4 排在时钟 0.6 的下一帧。
const after=(start:number,duration:number)=>Number((start+duration).toFixed(9))
const limit=128

function validTime(at:number){
  if(!Number.isFinite(at)||at<0)throw RangeError('时间必须是非负有限秒数')
  return at
}
function estimate(s:Skill,actors:Entity[],p:Project):Attachment{
  const a=actors[0]
  return {aim:p.aim,origins:Array.from({length:s.count},(_,i)=>({
    x:a.pos.x+a.velocity.x*i*s.interval,
    y:a.pos.y+a.height*.68+a.velocity.y*i*s.interval,
    z:a.pos.z+a.velocity.z*i*s.interval
  }))}
}

/** 每名施法者一条队列。只在 advance 时处理输入，不使用宿主计时器。 */
export function createInputQueue(initial:Project,runtime:Runtime,options:InputQueueOptions={}){
  const buffer=validTime(options.bufferSeconds??.15)
  const byEntry=options.cooldownBy==='entry'
  const key=(s:Slot)=>byEntry?s.entry:s.id
  let project=projectSchema.parse(initial),now=0
  let runs:Run[]=[],waiting:Waiting|undefined
  // 余韵可能比插入的新招更长。新招结束后，旧段不能重新接管角色。
  let foreground:Run|undefined
  const pending:Request[]=[]
  const recent=new Set<string>()
  const cooldowns=new Map<string,number>()
  const slot=(id:string)=>project.slots?.find(s=>s.id===id)
  const skill=(s:Slot)=>project.skills.find(q=>q.id===s.entry)!

  function enqueue(input:Press):EnqueueResult{
    validTime(input.at)
    if(typeof input.id!=='string'||!input.id.trim())throw Error('需要本次输入的唯一编号')
    if(recent.has(input.id)||waiting?.input.id===input.id||pending.some(p=>p.input.id===input.id))return 'duplicate'
    if(input.at<now)return 'late'
    const s=slot(input.slotId)
    if(!s)return 'unbound'
    if(pending.length>=limit)return 'full'
    const request={input:Object.freeze({...input}),entry:s.entry}
    const index=pending.findIndex(p=>p.input.at>input.at)
    pending.splice(index<0?pending.length:index,0,request)
    recent.add(input.id)
    if(recent.size>2048)recent.delete(recent.values().next().value!)
    return 'queued'
  }

  function actor(at:number){
    const play=foreground?.play
    // 同秒手动接招优先于尚未开始的自动后续。首段一旦接受就已占用。
    return play?.sequence.casts.findLast(c=>!c.passive&&(c.index===0||play.start+c.start<at-eps))
  }
  function windowFor(s:Slot,at:number):Window{
    const prev=actor(at)
    const start=prev?foreground!.play.start+prev.start:0
    return {
      open:prev?after(start,chainTime(prev.skill,skill(s))):0,
      end:prev?after(start,actionDuration(prev.skill)):0,
      previous:prev?.skill.id,cooldownUntil:cooldowns.get(key(s))??0
    }
  }
  function blocked(s:Slot,at:number):BlockReason|undefined{
    const states=[...options.statesAt?.(at)??[]]
    const caster=project.actors[0].id
    for(const {play} of runs){
      const elapsed=at-play.start
      if(elapsed>play.sequence.span)continue
      if(!play.sequence.casts.some(c=>c.start<=elapsed&&
        (c.skill.effect==='freeze'||c.skill.effect==='silence')&&c.contacts.some(e=>e.target===caster)))continue
      for(const state of play.sequence.sample(elapsed).statuses)
        states.push({...state,start:state.start+play.start,end:state.end+play.start})
    }
    // checkCast 只用于控制规则。占用取实际前段，冷却按入口策略另计。
    return checkCast(skill(s),caster,at,[],states)
  }

  function plan(p:Project,entry:string,start:number,actors:Entity[]){
    return buildSequence(runtime,p.skills,entry,actors,(s,t,a,passive)=>
      options.bind?.(s,after(start,t),a,passive)??estimate(s,a,p),p.graph?.edges,p.graph?.behaviors)
  }

  /** 手动插入仅撤掉尚未起手的主动后续。已发出的轨迹、被动分支、控制仍可采样。 */
  function retain(run:Run,at:number):Playback|undefined{
    const {play,project:p}=run
    const future=play.sequence.casts.filter(c=>!c.passive&&c.index!==0&&play.start+c.start>=at-eps)
    if(!future.length)return
    const remove=new Set(future.map(c=>c.skill.id))
    const prefix:Project=p.graph?
      {...p,graph:{...p.graph,edges:p.graph.edges.filter(e=>!remove.has(e.to))}}:
      {...p,skills:p.skills.map(s=>s.link&&remove.has(s.link.next)?{...s,link:undefined}:s)}
    const cached=new Map(play.sequence.casts.map(c=>[c.skill.id,c]))
    const sequence=buildSequence(runtime,prefix.skills,play.entry,run.actors,(s,t,a,passive)=>{
      const cast=cached.get(s.id)
      if(cast&&Math.abs(cast.start-t)<eps)return {origins:cast.origins,aim:cast.aim}
      return options.bind?.(s,after(play.start,t),a,passive)??estimate(s,a,p)
    },prefix.graph?.edges,prefix.graph?.behaviors)
    return {...play,sequence}
  }

  function resolve(r:Request,at:number,out:Decision[]){
    const {input,entry}=r,s=slot(input.slotId)
    const receipt={input,entry,at}
    function reject(reason:Extract<Decision,{kind:'rejected'}>['reason'],detail?:string){
      out.push({...receipt,kind:'rejected',reason,...detail?{detail}:{}})
    }
    if(!s||s.entry!==entry)return reject('rebound')
    if('anchor' in r&&r.anchor!==actor(at))return reject('windowChanged')
    const w=windowFor(s,at)
    try{
      const control=blocked(s,at)
      if(control)return reject(control)
      if(at+eps<w.cooldownUntil)return reject('cooldown')
      if(at+eps<w.open){
        if(w.open>input.at+buffer+eps)return reject('tooEarly')
        if(waiting)replace(at,out)
        waiting={input,entry,due:w.open,anchor:actor(at)}
        out.push({...receipt,kind:'buffered',due:w.open})
        return
      }
      if(runs.length>=limit)return reject('capacity')
      const first=skill(s)
      const snapshotAt=after(at,pHasBehavior(project,entry)?0:first.release)
      const actors=Array.from(options.actorsAt?.(snapshotAt)??project.actors,
        a=>({...a,pos:{...a.pos},velocity:{...a.velocity}}))
      if(actors[0]?.id!==project.actors[0].id)throw Error('施法者编号变化，请新建队列')
      const sequence=plan(project,entry,at,actors)
      if(!sequence.casts.length)throw Error(sequence.reason||'没有可以开始的节点')
      const previous=foreground
      const retained=previous&&retain(previous,at)
      if(waiting)replace(at,out)
      if(retained)previous!.play=retained
      const play={id:input.id,slotId:input.slotId,entry,start:at,sequence}
      foreground={play,actors,project}
      runs.push(foreground)
      const cooldownUntil=after(at,first.cooldown)
      cooldowns.set(key(s),cooldownUntil)
      out.push({...receipt,kind:'started',play,cooldownUntil,mode:at+eps<w.end?'chain':'start',
        ...retained?{retained}:{}})
    }catch(e){reject('failed',e instanceof Error?e.message:String(e))}
  }
  function replace(at:number,out:Decision[]){
    if(!waiting)return
    out.push({input:waiting.input,entry:waiting.entry,at,kind:'rejected',reason:'replaced'})
    waiting=undefined
  }
  function prune(at:number){
    runs=runs.filter(r=>r.play.start+r.play.sequence.span+eps>=at)
    if(foreground&&runs.at(-1)!==foreground)foreground=undefined
    for(const [k,t] of cooldowns)if(t<=at)cooldowns.delete(k)
  }

  function advance(to:number):Decision[]{
    if(validTime(to)<now)throw RangeError('时钟不能回退，回放请从初始输入重建')
    const out:Decision[]=[]
    for(;;){
      const press=pending[0]?.input.at??Infinity,due=waiting?.due??Infinity
      const at=Math.min(press,due)
      if(at>to)break
      prune(at)
      if(due<=press){
        const request=waiting!
        waiting=undefined
        resolve(request,at,out)
      }else resolve(pending.shift()!,at,out)
    }
    now=to
    prune(to)
    return out
  }

  /** 已启动的表演保留旧工程快照。被移除或换绑的输入作废，原位置冷却保留。 */
  function setProject(next:Project):Decision[]{
    const p=projectSchema.parse(next)
    if(p.actors[0].id!==project.actors[0].id)throw Error('施法者编号变化，请新建队列')
    project=p
    const out:Decision[]=[]
    function stale({input,entry}:Request){
      if(slot(input.slotId)?.entry===entry)return false
      out.push({input,entry,at:now,kind:'rejected',reason:'rebound'})
      return true
    }
    if(waiting&&stale(waiting))waiting=undefined
    for(let i=pending.length-1;i>=0;i--)if(stale(pending[i]))pending.splice(i,1)
    return out
  }

  return {enqueue,advance,setProject,
    get now(){return now},
    get buffered(){return waiting&&{input:waiting.input,due:waiting.due}},
    window(slotId:string){
      const s=slot(slotId)
      return s&&windowFor(s,now)
    },
    /** 每次 advance 后按当前快照采样，旧段不再拥有演员姿态。 */
    live(){return runs.map(run=>({...run.play,time:now-run.play.start,foreground:run===foreground}))}
  }
}

function pHasBehavior(p:Project,id:string){
  return Object.hasOwn(p.graph?.behaviors??{},id)
}

export type InputQueue=ReturnType<typeof createInputQueue>
