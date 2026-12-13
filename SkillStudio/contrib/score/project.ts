import {actionDuration,projectSchema,timeline,type Project} from '../../sdk/document.js'
import {buildSequence,type Attachment} from '../../sdk/kit.js'
import type {Entity,Skill} from '../../sdk/model.js'
import type {Runtime} from '../../sdk/runtime.js'
import type {Cue,Input,Score,ScoreNode,ScoreOptions} from './schema.js'

export type Bind=(s:Skill,start:number,actors:Entity[],passive:boolean)=>Attachment
export type ImportOptions={first?:string;bind?:Bind}

/** 由 SDK 的实际排演展开可编辑的通道和延时。工程或挂点变化后重新展开。 */
export function fromProject(project:Project,runtime:Runtime,{first,bind}:ImportOptions={}){
  const p=projectSchema.parse(project)
  const parent=new Map((p.graph?.edges??p.skills.flatMap(s=>s.link?[{from:s.id,to:s.link.next,...s.link}]:[]))
    .map(e=>[e.to,e]))
  const root=first??p.skills.find(s=>!parent.has(s.id))?.id??p.skills[0]?.id
  const graph:Score={version:1,fps:p.fps,entry:'root',nodes:[{op:'parallel',id:'root'}],edges:[]}
  const inputs:Input[]=[]
  const options:ScoreOptions={actors:p.actors,aim:p.aim,inputs}
  if(!root)return {score:graph,options,sequence:undefined}
  if(!p.skills.some(s=>s.id===root))throw Error('没有这个起始技能')
  const estimate:Bind=(s,start,[a])=>({aim:p.aim,origins:Array.from({length:s.count},(_,i)=>({
    x:a.pos.x+a.velocity.x*i*s.interval,y:a.pos.y+a.height*.68,z:a.pos.z+a.velocity.z*i*s.interval
  }))})
  const sequence=buildSequence(runtime,p.skills,root,p.actors,bind??estimate,p.graph?.edges,p.graph?.behaviors)
  // Score 位置取第 0 帧。SDK 保存的是首发快照，不能把移动角色平移两次。
  const actors=sequence.sample(0).motion
  options.actors=p.actors.map((a,i)=>({...a,pos:actors[i].pos,velocity:actors[i].velocity}))
  const frame=(s:number)=>Math.max(0,Math.ceil(s*p.fps-1e-8))
  const group=new Map<string,{id:string;at:number}>()
  function connect(from:string,to:string,port='branch'){graph.edges.push({from,to,port})}
  function append(from:string,n:ScoreNode,delay=0){
    if(delay){
      const id=n.id+'/wait'
      graph.nodes.push({op:'delay',id,frames:delay})
      connect(from,id)
      connect(id,n.id,'done')
    }else connect(from,n.id)
    graph.nodes.push(n)
  }
  const all=sequence.casts.flatMap(c=>c.contacts.map(e=>({...e,at:c.start+e.time,cast:c})))
    .sort((a,b)=>a.at-b.at||a.cast.index-b.cast.index||a.shot-b.shot||a.target-b.target)
  // 与 SDK 的共享印记键相同。只在非免疫实体上发出碰撞和首次激活信号。
  const stacks=new Map<string,{end:number;value:number}>(),active=new Set<number>()
  for(const e of all){
    if(e.target<0||e.immune)continue
    const s=e.cast.skill
    const data={frame:frame(e.at),name:s.id,target:e.target,point:e.pos}
    inputs.push({...data,kind:'collision',value:e.shot})
    if(s.effect==='none')continue
    const key=e.target+'/'+(s.mark?'m/'+s.mark:'s/'+s.id)
    const old=stacks.get(key)
    const value=Math.min(s.stacks,1+(old&&old.end>e.at?old.value:0))
    stacks.set(key,{end:e.at+s.duration,value})
    if(value===s.stacks&&!active.has(e.cast.index)){
      inputs.push({...data,kind:'active',value:s.effect})
      active.add(e.cast.index)
    }
  }
  for(const c of sequence.casts){
    const s=c.skill,at=frame(c.start),release=frame(c.start+s.release),finish=frame(c.start+actionDuration(s))
    const edge=parent.get(s.id),prev=edge&&group.get(edge.from)
    const id='s/'+s.id
    group.set(s.id,{id,at})
    append(prev?.id??graph.entry,{op:'parallel',id,label:s.name},at-(prev?.at??0))
    if(c.behavior){
      const behavior=c.behavior,until=frame(c.start+behavior.duration)
      inputs.push({frame:at,kind:'release',name:s.id},{frame:until,kind:'finish',name:s.id})
      if(!c.targets?.length)inputs.push({frame:at,kind:'miss',name:s.id})
      if(behavior.kind==='delay'||!c.targets?.length)append(id,{op:'delay',id:id+'/hold',frames:until-at})
      for(const target of c.targets??[]){
        inputs.push({frame:at,kind:'collision',name:s.id,target})
        append(id,{op:'cue',id:id+'/move/'+target,channel:behavior.kind==='shield'?'vfx':'trajectory',
          subject:target,name:behavior.kind,frames:until-at,
          params:{skill:s.id,cast:c.index,part:'behavior',...behavior}})
      }
      continue
    }
    inputs.push({frame:release,kind:'release',name:s.id},{frame:finish,kind:'finish',name:s.id})
    if(!c.contacts.some(e=>e.target>=0&&!e.immune)){
      const o=c.origins[0]
      const extra=s.pattern==='field'||s.pattern==='sweep'?0:
        Math.max(...c.origins.map(v=>Math.hypot(v.x-o.x,v.y-o.y,v.z-o.z)))*(s.path==='return'?2:1)/s.speed
      inputs.push({frame:frame(c.start+timeline(s,c.actors,c.aim,o).last+extra),kind:'miss',name:s.id})
    }
    function cue(part:string,channel:Cue['channel'],name:string,start:number,stop:number,params:Cue['params']={}){
      append(id,{op:'cue',id:id+'/'+part,channel,name,frames:stop-start,
        params:{skill:s.id,cast:c.index,part,passive:c.passive,...params}},start-at)
    }
    if(!c.passive)cue('action','action',s.action,at,finish,{hand:s.hand,power:s.power})
    if(s.charge)cue('charge','vfx','charge',at,release,{color:s.look?.charge??s.color})
    const end=frame(c.start+c.span)
    cue('path','trajectory',s.id,release,end,{path:s.path,count:s.count,pattern:s.pattern??'flight'})
    if(s.body)cue('body','vfx',s.shape,release,end,{color:s.color,size:s.size})
    if(s.tail)cue('trail','vfx','trail',release,end,{color:s.look?.trail??s.accent,seconds:s.trail})
    if(s.sound!=='off')for(let i=0;i<s.count;i++){
      const t=frame(c.start+s.release+s.interval*i)
      cue('audio'+i,'audio',s.sound,t,t,{volume:s.volume,shot:i})
    }
    // 共用反馈轨，保留实际命中列表给宿主逐个绘制，避免区域连发膨胀成数万节点。
    if(c.contacts.length){
      const hit=frame(c.start+Math.min(...c.contacts.map(e=>e.time)))
      if(s.impact)cue('impact','vfx',s.look?.burst??'bloom',hit,end,{color:s.look?.impact??s.accent})
      if(s.status&&s.effect!=='none'&&active.has(c.index)){
        const begin=inputs.find(e=>e.kind==='active'&&e.name===s.id)!.frame
        cue('status','vfx',s.effect,begin,end)
      }
    }
  }
  inputs.sort((a,b)=>a.frame-b.frame)
  return {score:graph,options,sequence}
}

/** 需要范围跟随变速、位移和落点时按指定预览帧数显式缓存 SDK 位置。 */
export function captureMotion(sequence:ReturnType<typeof buildSequence>,fps:Score['fps'],last:number){
  if(!Number.isInteger(last)||last<0||last>=8192)throw RangeError('走位缓存请取第 0 至 8191 帧')
  const tracks:NonNullable<ScoreOptions['tracks']>=[]
  for(let f=0;f<=last;f++){
    const motion=sequence.sample(f/fps).motion
    for(const [i,a] of motion.entries()){
      if(!f)tracks.push({id:a.target,keys:[]})
      tracks[i].keys.push({frame:f,pos:a.pos})
    }
  }
  return tracks
}
