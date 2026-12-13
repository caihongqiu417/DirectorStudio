import React,{memo,useEffect,useMemo,useRef,useState} from 'react'
import {Background,Controls,Handle,MarkerType,Position,ReactFlow,ReactFlowProvider,useReactFlow,type Node,type NodeProps,type Connection} from '@xyflow/react'
import {ArrowDownRight,Check,Copy,Maximize2,Minimize2,Pause,Play,Plus,Redo2,Settings2,Sparkles,Trash2,Undo2,X} from 'lucide-react'
import {fields,modify,type Project,type Session} from '../sdk/document.js'
import type {Skill} from '../sdk/model.js'
import type {GraphEdge} from '../sdk/graph.js'
import {graphOf,graphRoot,removeNode,reviseGraph} from '../sdk/board.js'
import {blockValue,createBlockSkill} from '../sdk/blocks.js'
import {plan} from '../contrib/intent/index.js'
import {choreograph} from '../sdk/choreography.js'
import {followup} from '../sdk/followup.js'
import {createStrike,fighterEdit} from '../sdk/fighter.js'
import {slotEdit} from '../sdk/slotEdit.js'
import {impactEdit,splitImpact} from '../sdk/impactEdit.js'
import {cueEdit} from '../sdk/cueEdit.js'
import {SlotRack} from './slotRack.js'
import {chainTime,nearestOpponent} from '../sdk/combat.js'
import type {Sequence} from '../sdk/kit.js'
import {behaviorNames,makeBehavior,parseBehavior,type Behavior,type Kind} from '../sdk/behavior.js'
import '@xyflow/react/dist/style.css'
import './blueprint.css'
import {SkillParts} from './skillParts.js'

const ports={start:'起手',release:'出手',contact:'命中',miss:'落空',finish:'收势',active:'生效'}
type Trigger=keyof typeof ports
const tint={start:'#56dff3',release:'#85ccff',contact:'#72efc9',miss:'#ffae85',finish:'#c8a5ff',active:'#fee17c'}
const triggers=Object.keys(ports) as Trigger[]
const strikeNames={basic:'普攻',rising:'上挑',heavy:'重击',sweep:'横扫',empowered:'强化普攻'}
type Strike=keyof typeof strikeNames
function stageDistance(p:Project,distance:number){
  const target=nearestOpponent(p.actors)
  if(!target)throw Error('先在试验场加一个对手')
  const lead=p.actors[0],a=lead.pos,b=target.pos
  const bearing=Math.atan2(a.z-b.z,a.x-b.x)
  const pos={x:b.x+distance*Math.cos(bearing),y:0 as const,z:b.z+distance*Math.sin(bearing)}
  if(Math.max(Math.abs(pos.x),Math.abs(pos.z))>40)throw Error('试站位置超出场地，请在试验场调整站位')
  return {...p,actors:[{...lead,pos},...p.actors.slice(1)]}
}
const icons:Record<string,string>={field:'bloom',sweep:'wave',custom:'form0'}
const phrases=(s:Skill)=>{
  const hand=s.prop&&s.prop!=='none'?fields.prop.options![s.prop]:''
  const what=s.pattern==='sweep'?'近身光弧':s.pattern==='field'?'脚下法阵':s.path==='orbit'&&s.target==='self'?'环绕自身':fields.path.options![s.path]+fields.shape.options![s.shape]
  return [hand,fields.action.options![s.action],what,s.effect==='none'?'':fields.effect.options![s.effect]].filter(Boolean)
}
type Data={q:Skill,b?:Behavior,adjust:(key:string,v:number)=>void,index:number,selected:boolean,running:boolean,root:boolean,pick:(id:string)=>void,preview:(id:string)=>void,edit:()=>void,open:()=>void}
const Cue=memo(({data:d}:NodeProps<Node<Data>>)=>{
  const {q}=d,art=blockValue(q,'shape'),words=phrases(q)
  const b=d.b
  const pins:Trigger[]=b?b.kind==='delay'?['start','release','finish']:['start','release','contact','miss','finish']:triggers
  return <div className={'cue '+(b?'mechanic ':'')+(d.selected?'pickedCue ':'')+(d.running?'firing':'')} style={{'--inkTone':q.color} as React.CSSProperties}
    onClick={e=>{if(!(e.target as HTMLElement).closest('.react-flow__handle'))d.pick(q.id)}} data-cue={d.index}>
    <Handle type="target" position={Position.Left} id="in" aria-label={'接入第'+d.index+'段'}/>
    <div className="cueHead"><span>{String(d.index).padStart(2,'0')}</span><strong>{q.name==='新技能'||q.name==='新构想'||q.name.startsWith('初绘')||q.name.startsWith('流光 · ')?words.slice(0,2).join(''):q.name}</strong>
      <button className="nodrag openParts" aria-label={'展开第'+d.index+'段蓝图'} onClick={e=>{e.stopPropagation();d.open()}}>展开</button>
      <button className="nodrag" aria-label={'试放第'+d.index+'段'} onClick={e=>{e.stopPropagation();d.preview(q.id)}}><Play/></button>
      {!b&&<button className="nodrag" aria-label={'精修第'+d.index+'段'} onClick={e=>{e.stopPropagation();d.pick(q.id);d.edit()}}><Settings2/></button>}
    </div>
    <div className="cueBody">
      {b?<div className="cueParams nodrag nowheel">
        {([['duration','时长','秒'],['distance','距离','米'],['height','高度','米']] as const).map(([key,label,unit])=>{
          if(!(key in b)||key==='height'&&b.kind!=='launch')return null
          const v=Number(Reflect.get(b,key))
          return <label key={key+v}>{label}<input type="number" min={key==='duration'?.01:0} step={.1} defaultValue={v} aria-label={'第'+d.index+'段'+label}
            onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={e=>{const next=+e.target.value;e.target.value=String(v);if(v!==next)d.adjust(key,next)}}/>{unit}</label>
        })}
      </div>:q.melee?<div className="cueParams meleeParams nodrag nowheel">
        {([['release','出手',q.release,.25,2.5],['chain','接招',chainTime(q),q.release,q.release+q.recovery],['area','范围',q.area,.1,8]] as const).map(([key,label,value,min,max])=>
          <label key={key+value}>{label}<input type="number" min={min} max={max} step="any" defaultValue={Number(value.toFixed(3))}
            aria-label={'第'+d.index+'段'+label} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
            onBlur={e=>{const n=e.target.valueAsNumber;e.target.value=String(value);if(n!==value)d.adjust(key,n)}}/>{key==='area'?'米':'秒'}</label>)}
      </div>:<div className="cueText">
        <img draggable={false} src={'/blocks/'+(q.prop&&q.prop!=='none'?q.prop:icons[q.pattern??'']??icons[art]??art)+'.webp'} alt=""/>
        <span>{words.slice(-2).join(' · ')}</span>
        <small>{d.root?'起点　':''}{q.release} 秒出手</small>
      </div>}
      <div className="outputs">{pins.map(key=><div key={key} style={{color:tint[key]}}>{q.melee&&key==='finish'?'接招':!b?ports[key]:({start:'起手',release:'开始',finish:'结束',contact:'作用',miss:'无目标',active:'生效'})[key]}
        <Handle type="source" id={key} aria-label={'第'+d.index+'段'+ports[key]} position={Position.Right} style={{background:tint[key]}}/></div>)}</div>
    </div>
  </div>
})
const types={cue:Cue}
type Positions=NonNullable<Project['graph']>['positions']
function layout(p:Project,edges:GraphEdge[],positions:Positions){
  const result:Positions={}
  let row=0
  const place=(id:string,col:number)=>{
    const children=edges.filter(e=>e.from===id)
    const top=row
    if(!children.length)row++
    else children.forEach(e=>place(e.to,col+1))
    result[id]=positions[id]??{x:col*337+36,y:bottom+(top+row-1)*104+22}
  }
  let column=0
  let bottom=0
  const width=(id:string):number=>1+Math.max(0,...edges.filter(e=>e.from===id).map(e=>width(e.to)))
  for(const s of p.skills)if(!edges.some(e=>e.to===s.id)){
    const span=width(s.id)
    if(p.slots?.length&&column&&(p.previewEntry===s.id||column+span>6)){
      bottom=Math.max(0,...Object.values(result).map(a=>a.y))+193
      column=0
    }
    row=0;place(s.id,column)
    column=p.slots?.length?column+span:Math.floor(Math.max(...Object.values(result).map(a=>a.x))/337)+1
  }
  // New free nodes must not overlap a previously positioned component.
  const used=Object.keys(positions).filter(id=>result[id])
  for(const q of p.skills)if(!positions[q.id]){
    const a=result[q.id]
    while(used.some(id=>Math.abs(a.x-result[id].x)<240&&Math.abs(a.y-result[id].y)<174))a.x+=320
    used.push(q.id)
  }
  return result
}
type Props={
  sequence?:Sequence
  drawInput:(text:string)=>{project:Project,selectedId:string,question?:string},drawing:boolean,hasInk:boolean,clearInk:()=>void,hitCount?:number
  session:Session,s?:Skill,notice:string,playing:boolean,t:number,span:number,chain:string,old:boolean,compare:(on:boolean)=>void
  change:(id:string)=>void,pause:()=>void,play:(id:string)=>void,seek:(v:number)=>void,accept:()=>void,cancel:()=>void,refine:()=>void
  fail:(e:unknown)=>void,generate:(prompt:string,asNew:boolean)=>Promise<void>,busy:boolean,stop:()=>void
}
type History={p:Project,id:string}
function Canvas({session,s,notice,playing,t,span,chain,old,compare,change,pause,play,seek,accept,cancel,refine,fail,generate,busy,stop,drawInput,drawing,hasInk,clearInk,hitCount,sequence}:Props){
  const p=session.current,id=s?.id??'',flow=useReactFlow()
  const [tray,openTray]=useState(false)
  const [rack,setRack]=useState(false)
  const [performance,setPerformance]=useState(false)
  const [inside,showParts]=useState('')
  const [text,write]=useState(''),[edge,pickEdge]=useState(''),[large,expand]=useState(false)
  const [moving,position]=useState<Positions>({}),[hint,explain]=useState('')
  const back=useRef<History[]>([]),forward=useRef<History[]>([]),prior=useRef<History>({p,id})
  const [ver,bump]=useState(0),request=useRef(0)
  const current=useRef({id,session});current.current={id,session}
  useEffect(()=>{if(prior.current.p!==p){
    if(session.pending){back.current.push(prior.current);if(back.current.length>50)back.current.shift();forward.current=[]}
    else {back.current=[];forward.current=[]}
    bump(x=>x+1)
  }
  prior.current={p,id}},[p,id,session])
  const data=useMemo(()=>{try{return {...graphOf(p),issue:''}}catch(e){return {edges:[] as GraphEdge[],positions:{},issue:(e as Error).message}}},[p])
  const {edges,issue}=data
  const details=s&&inside===id&&!issue?s:undefined
  useEffect(()=>{showParts('')},[session])
  useEffect(()=>{if(inside&&inside!==id)showParts('')},[id,inside])
  const places=useMemo(()=>layout(p,edges,data.positions),[p,data])
  const root=id&&!issue?graphRoot(p,id):id
  const selected=edges.find(e=>e.to===edge)
  const fighter=p.skills.some(q=>q.melee)
  const currentCast=fighter?sequence?.casts.findLast(c=>c.start<=t&&!c.passive):undefined
  const running=currentCast?.skill.id??id
  const hits=fighter?sequence?.casts.filter(c=>c.skill.melee&&c.start+c.skill.release<=t+1e-7):undefined
  const combatInfo=hits?.map(c=>c.skill.name+(c.contacts.some(a=>a.target>0&&!a.immune)?' ✓':' 落空')).join(' → ')
  function fit(){requestAnimationFrame(()=>requestAnimationFrame(()=>void flow.fitView({padding:.13,minZoom:.18,maxZoom:1.05,duration:220})))}
  useEffect(()=>{if(p.skills.length&&!inside)fit()},[p.skills.length,large,rack,edges.length,inside])
  function checked(fn:()=>void){try{fn()}catch(e){fail(e)}}
  function edit(next:Project,k=id,run=false){
    session.propose(next);change(k);explain('')
    if(run)play(graphRoot(session.current,k))
  }
  function revise(list:GraphEdge[],pos=places,run=false,k=id){
    checked(()=>{edit(reviseGraph(p,list,pos),k,run);if(run)fit()})
  }
  function connect(c:Connection){
    const when=c.sourceHandle as Trigger
    if(!c.target||!c.source||!triggers.includes(when))return
    const item:GraphEdge={from:c.source,to:c.target,when,passive:(when==='release'||when==='start')&&!p.skills.find(q=>q.id===c.target)?.melee,wait:0}
    // A new incoming edge replaces the old one in a single cancellable edit.
    revise([...edges.filter(q=>q.to!==item.to),item],places,true,c.source)
    pickEdge(item.to)
  }
  function replace(patch:Partial<GraphEdge>){
    if(selected)revise(edges.map(e=>e===selected?{...e,...patch}:e),places,true,selected.from)
  }
  function remove(){
    checked(()=>{
      if(selected){revise(edges.filter(e=>e!==selected));pickEdge('')}
      else if(id){const next=removeNode(p,id);edit(next,next.skills[0]?.id??'')}
    })
  }
  function add(copy=false,behavior?:Behavior,strike?:Strike){
    checked(()=>{
      if(p.skills.length>=16)throw Error('本工程最多 16 段')
      const q:Skill=copy&&s?{...s,id:crypto.randomUUID(),name:s.name.slice(0,34)+' · 副本',link:undefined}:strike?createStrike(strike):createBlockSkill('新技能')
      const locks=copy?[...p.locks,...p.locks.filter(l=>l.id===id).map(l=>({...l,id:q.id}))]:p.locks
      const b=copy?p.graph?.behaviors?.[id]:behavior
      if(b&&!copy){q.name=behaviorNames[b.kind];q.color=b.kind==='shield'?'#9fafff':b.kind==='delay'?'#ffb66e':'#81eed2';q.sound='off'}
      const result=reviseGraph({...p,skills:[...p.skills,q],locks},edges,{...places,[q.id]:{x:Math.max(-280,...Object.values(places).map(pt=>pt.x))+330,y:24}})
      if(b)result.graph!.behaviors={...result.graph!.behaviors,[q.id]:b}
      if(strike)putCombo(result,q.id)
      else edit(result,q.id,!!b)
      openTray(false)
      pickEdge('')
    })
  }
  function putCombo(next:Project,k:string){
    const stage=!p.skills.length&&!session.pending&&next.skills[0]?.melee&&nearestOpponent(next.actors)
    edit(stage?stageDistance(next,1.58):next,k,true)
    if(stage)explain('已将施法者移到对手身前，可以在试验场改站位')
    pickEdge('');fit()
  }
  function quick(prompt:string){
    checked(()=>{
      const result=fighterEdit(p,prompt,id||undefined)
      if(!result)throw Error('先选一段，再接普攻')
      putCombo(result.project,result.selectedId)
    })
  }
  function travel(redo:boolean){
    const [a,b]=redo?[forward,back]:[back,forward],entry=a.current.pop()
    if(!entry)return
    b.current.push({p,id})
    if(entry.p===session.accepted)session.cancel();else session.propose(entry.p)
    prior.current={p:session.current,id:entry.id}
    change(entry.id);pickEdge('');bump(ver+1)
  }
  function finish(fn:()=>void){back.current=[];forward.current=[];pickEdge('');explain('');clearInk();fn()}
  async function submit(asNew:boolean){
    if(busy)return
    let prompt=text.trim()
    if(!prompt&&!hasInk){if(asNew)add();else fail('先写下想看到的效果');return}
    const token=++request.current
    try{
      const target=asNew?undefined:id
      const timed=target&&!hasInk&&cueEdit(p,prompt,target)
      if(timed){
        edit(timed,id)
        const parent=graphOf(timed).edges.find(e=>e.to===id&&e.when==='start')
        play(parent&&p.graph?.behaviors?.[id]?parent.from:id)
        write('');pickEdge('');return
      }
      const direct=!hasInk&&s&&!asNew&&impactEdit(p,prompt,target)
      if(direct){
        if(direct.whole)putCombo(direct.project,direct.selectedId)
        else{
          edit(direct.project,direct.selectedId)
          play(direct.selectedId)
          pickEdge('')
        }
        write('');return
      }
      const style=hasInk?undefined:splitImpact(prompt)
      const original=prompt
      if(style)prompt=style.text
      const styled=(next:Project)=>style?{...next,skills:next.skills.map(q=>
        next.graph?.behaviors?.[q.id]||p.skills.some(old=>old.id===q.id)?q:style.apply(q))}:next
      const equipped=!hasInk&&slotEdit(p,prompt,target)
      if(equipped){putCombo(styled(equipped.project),equipped.selectedId);setRack(true);write('');return}
      const combo=!hasInk&&fighterEdit(p,prompt,target)
      if(combo){putCombo(styled(combo.project),combo.selectedId);write('');return}
      const painting=hasInk?drawInput(prompt):followup(p,prompt,target,hitCount)
      if(painting?.question){fail(painting.question);write('');return}
      const changeSet=painting??choreograph(p,prompt,target)
      if(changeSet){
        edit(styled(changeSet.project),changeSet.selectedId,true);clearInk();write('');pickEdge('');return
      }
      const movement=parseBehavior(prompt)
      if(movement&&!/然后|命中后|落空后|出手时|同时|第.+段/.test(prompt)){
        if(asNew||!s){add(false,movement);write('');return}
        if(p.graph?.behaviors?.[id]){
          const next={...p,graph:{...p.graph,behaviors:{...p.graph.behaviors,[id]:movement}}}
          edit(modify(next,id,{name:behaviorNames[movement.kind]}),id,true);write('');return
        }
      }
      if(!asNew&&s||/然后|落空后|出手时|同时|第.+段|命中后/.test(prompt)){
        const result=await plan({project:p,activeId:asNew?null:id||null,selectedIds:!asNew&&id?[id]:[],text:prompt,time:t,revision:session.revision})
        if(token!==request.current||current.current.id!==id||current.current.session!==session||session.revision!==result.revision)return
        if(!result.unresolved.length&&result.selectedId){
          const k=result.selectedId
          const doc=reviseGraph(result.project,graphOf(result.project).edges,result.project.graph?.positions??{})
          edit(doc,k,true);pickEdge('');write('');explain(result.summary);fit();return
        }
        if(/第.+段|保留|别动|同时/.test(prompt)&&result.unresolved.length)throw Error(result.unresolved.join(' · '))
      }
      await generate(original,asNew)
      if(token===request.current){write('');pickEdge('')}
    }catch(e){fail(e)}
  }
  const pick=(k:string)=>{pickEdge('');if(k!==id)change(k)}
  function openParts(k:string){
    if(issue){fail(issue);return}
    pickEdge('');setRack(false);openTray(false);setPerformance(false)
    change(k);showParts(k)
  }
  const expressive=s&&!p.graph?.behaviors?.[s.id]
  const feel=s?.expression??{weight:1,amplitude:1,shade:'light' as const}
  const adjustFeel=(changes:Partial<NonNullable<Skill['expression']>>)=>checked(()=>{
    edit(modify(p,id,{expression:{...feel,...changes}}),id)
    play(id)
  })
  const nodes=useMemo(()=>p.skills.map((q,i)=>({
    id:q.id,type:'cue',initialWidth:p.graph?.behaviors?.[q.id]?216:238,initialHeight:p.graph?.behaviors?.[q.id]?141:163,position:moving[q.id]??places[q.id],
    data:{q,b:p.graph?.behaviors?.[q.id],adjust:(key:string,value:number)=>checked(()=>{
      if(q.melee){
        if(!Number.isFinite(value))throw Error('请填入数字')
        if(key==='chain'&&(value<q.release||value>q.release+q.recovery))throw Error('接招时间要在出手和收势之间')
        const melee=key==='chain'?{...q.melee,chain:value}:{...q.melee,chain:Number((value+chainTime(q)-q.release).toFixed(4))}
        const changes=key==='area'?{area:value}:key==='chain'?{melee}:{release:value,melee}
        edit(modify(p,q.id,changes),q.id,true);return
      }
      const old=p.graph!.behaviors![q.id]
      if(p.locks.some(l=>l.id===q.id&&l.part==='casting'))throw Error('释放规则已锁定')
      edit({...p,graph:{...p.graph!,behaviors:{...p.graph!.behaviors,[q.id]:{...old,[key]:value}}}},q.id,true)
    }),index:i+1,selected:q.id===id,running:playing&&q.id===running,root:!edges.some(e=>e.to===q.id),pick,preview:play,edit:refine,open:()=>openParts(q.id)}
  })),[p,id,playing,running,moving,places,edges])
  const lines=edges.map(e=>({id:e.to,source:e.from,target:e.to,sourceHandle:e.when,targetHandle:'in',animated:playing,
    style:{stroke:tint[e.when],strokeWidth:e.to===edge?4:2.2},interactionWidth:22,markerEnd:{type:MarkerType.ArrowClosed,color:tint[e.when]},
    label:e.wait?'+'+e.wait+'s':e.passive?'同时':undefined,labelStyle:{fill:tint[e.when]},labelBgStyle:{fill:'#132031'}}))
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if((e.target as HTMLElement).matches('input,select,textarea'))return
      if(e.key==='Escape'&&details){showParts('');return}
      if(e.key==='Delete'&&selected&&!details)remove()
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();travel(e.shiftKey)}
    }
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
  })
  return <div className={'blueprint '+(large?'expanded ':'')+(details?'partsOpen':'')}>
    <div className="boardBar">
      <div className="row">
        {details&&<><button className="partBack" onClick={()=>showParts('')}>返回整套</button>
          <strong className="partName" title={details.name}>{p.skills.indexOf(details)+1} · {details.name}</strong>
          <button className="primary" title="从这招开始，按连线继续" onClick={()=>play(id)}><Play/>试放本招</button></>}
        <button className={details?'quiet':'primary'} disabled={!s} onClick={()=>{showParts('');play(root)}}><Play/>{details||edges.length?'试放整图':'试放'}</button>
        <button className="icon" aria-label={playing?'暂停':'从头播放'} disabled={!s} onClick={playing?pause:()=>play(id)}>{playing?<Pause/>:<ArrowDownRight/>}</button>
        {s&&<><input aria-label="回看进度" type="range" min={0} max={span} step={1/p.fps} value={t} onChange={e=>seek(+e.target.value)}/><small>{t.toFixed(1)} 秒</small></>}
      </div>
      <div className="grow"/>
      {details?null:selected?<div className="row wireEdit">
        <select aria-label="触发" value={selected.when} onChange={e=>replace({when:e.target.value as Trigger})}>{triggers.map(k=><option key={k} value={k}>{ports[k]}</option>)}</select>
        <label>等待 <input aria-label="等待秒数" type="number" min={0} max={15} step={.1} value={selected.wait} onChange={e=>replace({wait:Number(e.target.value)})}/> 秒</label>
        {!p.skills.find(q=>q.id===selected.to)?.melee&&<label><input aria-label="同时播放" type="checkbox" checked={selected.passive} onChange={e=>replace({passive:e.target.checked})}/> 同时播放</label>}
        <button className="quiet" onClick={remove}>断开</button><button className="icon" aria-label="关闭连线设置" onClick={()=>pickEdge('')}><X/></button>
      </div>:<>
        {s&&<button title="插到选中段之后，保留后续动作" onClick={()=>quick('接普攻')}>接普攻</button>}
        {fighter&&<button onClick={()=>checked(()=>edit(stageDistance(p,1.58),id,true))}>贴身试</button>}
        {fighter&&<button title="离最近的对手 5 米试招" onClick={()=>checked(()=>edit(stageDistance(p,5),id,true))}>拉远试</button>}
        <button onClick={()=>openTray(!tray)} disabled={!!issue} aria-pressed={tray}><Plus/>加节点</button>
        <button onClick={()=>{setRack(!rack);openTray(false)}} disabled={!!issue} aria-pressed={rack}>技能栏</button>
        <button className="icon" aria-label="复制节点" title="复制节点" disabled={!id||!!issue} onClick={()=>add(true)}><Copy/></button>
        <button className="icon" aria-label="删除节点" title="删除节点" disabled={!id||!!issue} onClick={remove}><Trash2/></button>
      </>}
      <div className="sep"/>
      <button className="icon" aria-label="退一步" title="退一步" disabled={!back.current.length} onClick={()=>travel(false)}><Undo2/></button>
      <button className="icon" aria-label="重做一步" title="重做一步" disabled={!forward.current.length} onClick={()=>travel(true)}><Redo2/></button>
      <button className="icon" aria-label="展开画布" title="展开画布" onClick={()=>expand(!large)}>{large?<Minimize2/>:<Maximize2/>}</button>
      {session.pending&&<>
        {session.accepted.skills.some(q=>q.id===id)&&<button onClick={()=>compare(!old)}>{old?'回到预览':'对比'}</button>}
        <button onClick={()=>finish(cancel)}>放弃</button><button className="primary" onClick={()=>finish(accept)}><Check/>采用</button>
      </>}
    </div>
    {tray&&<div className="nodeTray">
      <div className="row split"><strong>独立动作与效果</strong><button className="icon" aria-label="收起组件" onClick={()=>openTray(false)}><X/></button></div>
      <div>{(Object.keys(behaviorNames) as Kind[]).map(k=><button key={k} onClick={()=>add(false,makeBehavior(k))}>{behaviorNames[k]}</button>)}</div>
      <div>{(Object.keys(strikeNames) as Strike[]).map(k=><button key={k} onClick={()=>add(false,undefined,k)}>{strikeNames[k]}</button>)}</div>
      <div>{['穿身','回到原地'].map(prompt=><button key={prompt} onClick={()=>{quick(prompt);openTray(false)}}>{prompt}</button>)}<button onClick={()=>add()}>空白节点</button></div>
    </div>}
    <div className={'mapCanvas'+(rack?' rackOpen':'')}>
      {details?<SkillParts key={id} p={p} skill={details} edges={edges} open={openParts} seek={seek} time={t} sequence={sequence}
        update={next=>checked(()=>{edit(next(),id);play(id)})}/>:<>
      <ReactFlow nodes={nodes} edges={lines} nodeTypes={types} colorMode="dark" connectOnClick nodeOrigin={[0,0]} minZoom={.12} maxZoom={2}
        deleteKeyCode={null} panOnDrag onConnect={connect} onPaneClick={()=>{pickEdge('');openTray(false)}}
        onEdgeClick={(_,e)=>pickEdge(e.id)} onNodesChange={list=>{for(const c of list)if(c.type==='position'&&c.position&&c.dragging)position(prev=>({...prev,[c.id]:c.position!}))}}
        onNodeDragStop={(_,n)=>{position({});revise(edges,{...places,[n.id]:n.position})}}>
        <Background gap={21} size={1.15} color="#33455a"/><Controls showInteractive={false} onFitView={fit}/>
      </ReactFlow>
      {rack&&<SlotRack p={p} s={s} pick={pick} play={play} fail={fail} edit={(project,k,run)=>{pickEdge('');edit(project,k,run)}}/>}
      {!s&&<div className="emptyMap"><Sparkles/><strong>写下第一段动作</strong>
        <div className="fighterTry"><button onClick={()=>quick('普攻接重击再接普攻')}>普攻 → 重击 → 普攻</button>
        <button onClick={()=>quick('突进到对手身边，普攻，接上挑击飞，落地再接强化普攻')}>突进挑飞，落地接强化普攻</button>
        <button onClick={()=>{setRack(true);write('技能用穿身，普攻用普攻，大招用重击再回到原地')}}>试试自己配招</button></div>
      </div>}
      {s&&<div className="mapTip">{issue||combatInfo||hint||chain||'从右侧彩点连到下一段的左侧圆点 · 点线改节奏'}</div>}
      </>}
    </div>
    {performance&&expressive&&<div className="performanceBar">
      <strong>{s.name}</strong>
      {(['amplitude','weight'] as const).map(k=><div key={k}>
        <span>{k==='amplitude'?'动作幅度':'打击力度'}</span>
        <button aria-label={k==='amplitude'?'缩小幅度':'减轻力度'} disabled={feel[k]<=.4} onClick={()=>adjustFeel({[k]:Math.max(.4,+(feel[k]-.2).toFixed(2))})}>−</button>
        <output>{+feel[k].toFixed(2)}×</output>
        <button aria-label={k==='amplitude'?'加大幅度':'加重力度'} disabled={feel[k]>=1.8} onClick={()=>adjustFeel({[k]:Math.min(1.8,+(feel[k]+.2).toFixed(2))})}>＋</button>
      </div>)}
      <div>{(['light','ink'] as const).map(shade=><button key={shade} aria-pressed={feel.shade===shade} onClick={()=>adjustFeel({shade})}>{shade==='ink'?'墨色':'亮色'}</button>)}</div>
      <button className="icon" aria-label="关闭动作调节" onClick={()=>setPerformance(false)}><X/></button>
    </div>}
    <form className="graphPrompt" onSubmit={e=>{e.preventDefault();void submit(!s)}}>
      <Sparkles/>{s&&<small>第 {p.skills.indexOf(s)+1} 段</small>}
      <input aria-label="蓝图描述" maxLength={1200} value={text} onChange={e=>write(e.target.value)} placeholder={drawing?'画完就能预览，也可以补一句「蓄完让里面的人飞一点」':rack&&p.slots?.length?'试试「先技能，再普攻，最后接大招」或「把大招换成上挑击飞」':s?'想改哪儿？比如「蓄力太久了」或「这把再大点」':'写一句想法，比如「先突进三米，挥出金色光弧，命中后击飞」'}/>
      {busy?<button type="button" onClick={stop}>停止生成</button>:<>
        {expressive&&!drawing&&<button type="button" aria-pressed={performance} onClick={()=>setPerformance(!performance)}>幅度与力度</button>}
        {s&&!drawing&&<button type="button" onClick={()=>void submit(true)}><Plus/>新建一段</button>}
        <button type="submit" className="primary">{drawing?'预览笔迹':s?'修改选中':'生成蓝图'}</button></>}
    </form>
    {notice&&!s&&<small className="mapNotice">{notice}</small>}
  </div>
}
export function Blueprint(props:Props){return <ReactFlowProvider><Canvas {...props}/></ReactFlowProvider>}
