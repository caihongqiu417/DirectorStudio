import React,{useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,Ban,Check,ChevronLeft,ChevronRight,Columns2,Copy,Hourglass,LockKeyhole,Pause,Play,Plus,Redo2,Settings2,Snowflake,Trash2,Undo2,VolumeX,Wind,GripVertical,Orbit,Sparkles} from 'lucide-react'
import {createBlockSkill,applyBlock,blockValue,type BlockSlot} from '../sdk/blocks.js'
import {stepsOf,editSteps,type StepEdit} from '../sdk/steps.js'
import {modify,fields,type Project,type Part,type Changes,type Session} from '../sdk/document.js'
import type {Skill} from '../sdk/model.js'

type Group={slot:BlockSlot,label:string,title:string,part:Part,tone:string,items:Record<string,string>}
const groups:Group[]=[
  {slot:'action',label:'动作',title:'怎么出手？',part:'action',tone:'#83e6d1',items:{cast:'抬手',gather:'聚气',leap:'腾空',sweep:'横扫'}},
  {slot:'shape',label:'造型',title:'放出什么？',part:'body',tone:'#80caff',items:{wing:'晶蝶',crystal:'棱晶',orb:'灵珠',ring:'星环',form0:'莲心',form1:'风羽',form5:'金纺',form6:'千瓣'}},
  {slot:'path',label:'路线',title:'怎么飞？',part:'trail',tone:'#baa6ff',items:{line:'直飞',arc:'抛弧',home:'追踪',return:'折返',orbit:'环绕自己'}},
  {slot:'impact',label:'绽放',title:'落点开什么花？',part:'impact',tone:'#ffb98f',items:{bloom:'花开',wave:'涟漪',spiral:'漩涡',shards:'碎晶',none:'不绽放'}},
  {slot:'status',label:'状态',title:'留下什么效果？',part:'status',tone:'#ffa6ce',items:{freeze:'冰冻',root:'定身',slow:'减速',silence:'沉默',haste:'加速',none:'无状态'}}
]
const symbols:Record<string,typeof Snowflake>={none:Ban,freeze:Snowflake,root:LockKeyhole,slow:Hourglass,silence:VolumeX,haste:Wind,custom:Sparkles}
const colors=['#54eaff','#ad89ff','#ff82bc','#ff8b5d','#ffe375','#5affb1']
const pad=(i:number)=>String(i+1).padStart(2,'0')
const tone=(v:string)=>({'--tone':v} as React.CSSProperties)
function Art({name}:{name:string}){
  const Icon=symbols[name]
  return Icon?<span className={'glyph g-'+name}><Icon/></span>:<img src={'/blocks/'+name+'.webp'} alt="" draggable={false}/>
}
function head(p:Project,id:string){
  const seen=new Set<string>()
  while(!seen.has(id)){
    seen.add(id)
    const parents=p.skills.filter(x=>x.link?.next===id)
    if(parents.length!==1)return id
    id=parents[0].id
  }
  return id
}
type RecordStep={project:Project,id:string,tab:number,first?:string,filled:BlockSlot[]}
type Props={
  session:Session,s?:Skill,pending:boolean,old:boolean,compare:(b:boolean)=>void
  playing:boolean,time:number,span:number,play:(id:string)=>void,pause:()=>void,resume:()=>void,seek:(t:number)=>void
  change:(id:string,slot?:BlockSlot)=>void,fail:(e:unknown)=>void,accept:()=>void,cancel:()=>void,refine:(part:Part)=>void,notice:string
}
export function BlockDesk({session,s,pending,old,compare,playing,time,span,play,pause,resume,seek,change,fail,accept,cancel,refine,notice}:Props){
  const p=session.current,id=s?.id??'',root=head(p,id),{skills,shared,cycle}=stepsOf(p,root)
  const place=skills.findIndex(k=>k.id===id)
  const [tab,focus]=useState(0),[first,guide]=useState<string>(),[filled,fill]=useState<BlockSlot[]>([])
  const [drag,begin]=useState<{key:string,slot:BlockSlot} | {step:string}>()
  const [over,hover]=useState('')
  const prev=useRef<RecordStep[]>([]),next=useRef<RecordStep[]>([]),last=useRef(p)
  const group=groups[tab],{slot}=group
  const active=s?blockValue(s,slot):'',learning=first===id||!s
  const current=():RecordStep=>({project:p,id,tab,first,filled})
  const scroll=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(last.current!==p){
    prev.current=[];next.current=[];last.current=p
    guide(undefined);fill([]);focus(0)
  }},[p])
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=0},[tab])
  useEffect(()=>{document.querySelector('.chainStrip [aria-current="step"]')?.scrollIntoView({block:'nearest',inline:'nearest'})},[id,place])
  function commit(project:Project,selected:string,part?:BlockSlot,log=true){
    if(project===session.accepted)session.cancel()
    else session.propose(project)
    if(log){prev.current.push(current());if(prev.current.length>50)prev.current.shift();next.current=[]}
    last.current=session.current;change(selected,part)
  }
  function travel(redo:boolean){
    const a=redo?next:prev,b=redo?prev:next,entry=a.current.pop()
    if(!entry)return
    b.current.push(current())
    commit(entry.project,entry.id,groups[entry.tab].slot,false)
    guide(entry.first);fill(entry.filled);focus(entry.tab)
  }
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!(e.target as Element).matches('input,textarea,select')&&(pending||next.current.length)){
        e.preventDefault();travel(e.shiftKey)
      }
    }
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
  })
  function useBlock(key:string){
    try{
      const skill=s??createBlockSkill('新技能')
      const doc=s?p:{...p,skills:[...p.skills,skill]}
      commit(applyBlock(doc,skill.id,slot,key),skill.id,slot)
      if(learning){
        const done=[...new Set([...filled,slot])]
        fill(done)
        const i=groups.findIndex(g=>!done.includes(g.slot))
        guide(i<0?undefined:skill.id)
        if(i>=0)focus(i)
      }
    }catch(e){fail(e)}
  }
  function tweak(values:Changes,part?:BlockSlot){
    try{commit(modify(p,id,values),id,part)}catch(e){fail(e)}
  }
  function arrange(op:StepEdit){
    try{
      const r=editSteps(p,root,op)
      if(r.project===p)return
      commit(r.project,r.selected,'action')
      if(op.action==='insert'){focus(0);fill([]);guide(r.selected)}
      else guide(undefined)
    }catch(e){fail(e)}
  }
  function drop(){begin(undefined);hover('')}
  function finish(fn:()=>void){
    prev.current=[];next.current=[];guide(undefined);fill([]);fn()
  }
  const canOrder=!shared&&!cycle
  const many=skills.length>1
  const label=learning?'点一块，或拖到下方亮起的位置':'点选替换 · 其他积木保留'
  const selectStep=(k:string)=>{change(k,'action');focus(0)}
  return <>
    <div className="palette" style={tone(group.tone)}>
      <div className="paletteTop">
        <div className="row split"><span className="kind">{pad(tab)} / 05　{group.label}</span>
          <div className="row"><button className="icon" aria-label="上一类" disabled={tab===0} onClick={()=>focus(tab-1)}><ChevronLeft/></button>
          <button className="icon" aria-label="下一类" disabled={tab===4} onClick={()=>focus(tab+1)}><ChevronRight/></button></div></div>
        <h2>{group.title}</h2><small>{label}</small>
      </div>
      <div className="tray" ref={scroll}>
        <div className="pieces">
          {Object.entries(group.items).map(([key,name])=><button className="piece" key={key} data-piece={key}
            aria-label={name} aria-pressed={active===key&&(!learning||filled.includes(slot))} draggable
            onDragStart={e=>{e.dataTransfer.setData('text/plain',key);e.dataTransfer.effectAllowed='copy';begin({slot,key})}}
            onDragEnd={drop} onClick={()=>useBlock(key)}>
            <Art name={key}/><span className="caption">{name}</span><Check className="picked"/>
          </button>)}
        </div>
      </div>
      {s?<div className="mix">
        <div className="row split"><small>数量</small><div className="row">{[1,3,5].map(n=><button key={n} aria-pressed={s.count===n} onClick={()=>tweak({count:n},'shape')}>{n} 枚</button>)}</div></div>
        <div className="row split"><small>主色</small><div className="row swatches">
          {colors.map((color,i)=><button className="swatch" key={color} aria-label={['冰蓝','柔紫','桃粉','珊瑚','暖金','青绿'][i]} style={{backgroundColor:color}} aria-pressed={color===s.color} onClick={()=>tweak({color},'shape')}/>)}
          <input type="color" aria-label="自定主色" value={s.color} onChange={e=>tweak({color:e.target.value},'shape')}/>
        </div></div>
        {slot==='status'&&s.effect!=='none'&&<div className="row split"><small>持续</small><div className="row">{[1,2,3].map(n=><button key={n} aria-pressed={s.duration===n} onClick={()=>tweak({duration:n},'status')}>{n} 秒</button>)}</div></div>}
        <button className="quiet more" onClick={()=>refine(group.part)}><Settings2/>精修{group.label}<ArrowRight/></button>
      </div>:<div className="firstTip"><Sparkles/>选好第一块，就能看到角色试放。</div>}
    </div>
    {s&&<div className="blockPlayer">
      <button className="primary" onClick={()=>play(root)}><Play/>{many?'整套试放':'试放'}</button>
      <button className="icon" aria-label={playing?'暂停':'继续播放'} onClick={playing?pause:resume}>{playing?<Pause/>:<Play/>}</button>
      <input aria-label="积木试放进度" type="range" min={0} max={span} step={1/p.fps} value={time} onChange={e=>seek(+e.target.value)}/>
      <span>{time.toFixed(1)} / {span.toFixed(1)} 秒</span>
    </div>}
    <div className="blockDock">
      <div className="row chainBar">
        {!s?<strong><Orbit/>我的第一招</strong>:<>
          <div className="chainStrip">
            {skills.map((q,i)=><React.Fragment key={q.id}>
              {i>0&&<select aria-label={'第'+(i+1)+'招触发时机'} value={skills[i-1].link!.when} onChange={e=>{
                const prior=skills[i-1]
                try{commit(modify(p,prior.id,{link:{...prior.link!,when:e.target.value as NonNullable<Skill['link']>['when']}}),root);play(root)}catch(err){fail(err)}
              }}>
                <option value="finish">收招后</option><option value="contact">命中后</option><option value="release">出手时</option><option value="miss">落空后</option><option value="active">生效后</option>
              </select>}
              <button className={'stepChip '+(over===q.id?'isOver':'')} data-step={i} draggable={canOrder&&many} aria-current={id===q.id?'step':undefined}
                onClick={()=>selectStep(q.id)} onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',q.id);begin({step:q.id})}}
                onDragOver={e=>{if(drag&&'step' in drag){e.preventDefault();hover(q.id)}}} onDragLeave={()=>hover('')}
                onDragEnd={drop} onDrop={e=>{if(drag&&'step' in drag){e.preventDefault();arrange({action:'move',id:drag.step,to:i})}drop()}}>
                {many&&<GripVertical/>}{pad(i)} <span>{q.name}</span>
              </button>
            </React.Fragment>)}
          </div>
          {canOrder?<><button className="addStep" disabled={p.skills.length>=16} onClick={()=>arrange({action:'insert',after:id,skill:createBlockSkill('第 '+(skills.length+1)+' 招')})}><Plus/>接一招</button>
            <div className="row orderTools">
              {many&&<button className="icon" title="前移" aria-label="前移" disabled={place===0} onClick={()=>arrange({action:'move',id,to:place-1})}><ArrowLeft/></button>}
              {many&&<button className="icon" title="后移" aria-label="后移" disabled={place===skills.length-1} onClick={()=>arrange({action:'move',id,to:place+1})}><ArrowRight/></button>}
              <button className="icon" title="复制这招" aria-label="复制这招" disabled={p.skills.length>=16} onClick={()=>arrange({action:'duplicate',id})}><Copy/></button>
              {many&&<button className="icon" title="移除这招" aria-label="移除这招" onClick={()=>arrange({action:'remove',id})}><Trash2/></button>}
            </div></>:<button className="quiet" onClick={()=>refine('casting')}>精修{shared?'共享':'循环'}联动</button>}
          {p.skills.length>skills.length&&<select aria-label="切换技能" value={id} onChange={e=>selectStep(e.target.value)}>
            {p.skills.map(q=><option key={q.id} value={q.id}>{q.name}</option>)}
          </select>}
        </>}
        <span className="grow"/><div className="row history">
          <button title="退一步" aria-label="退一步" className="icon" disabled={!prev.current.length} onClick={()=>travel(false)}><Undo2/></button>
          <button title="重做一步" aria-label="重做一步" className="icon" disabled={!next.current.length} onClick={()=>travel(true)}><Redo2/></button>
        </div>
      </div>
      <div className="sockets">
        {groups.map((g,i)=>{
          const val=s?blockValue(s,g.slot):'',empty=!s||learning&&!filled.includes(g.slot)
          return <button key={g.slot} data-slot={g.slot} aria-label={'选择'+g.label} aria-pressed={i===tab}
            className={'socket '+(empty?'blank ':'')+(over===g.slot?'isOver':'')} style={tone(g.tone)} onClick={()=>focus(i)}
            onDragOver={e=>{if(drag&&'slot' in drag&&drag.slot===g.slot){e.preventDefault();hover(g.slot)}}} onDragLeave={()=>hover('')}
            onDrop={e=>{if(drag&&'slot' in drag&&drag.slot===g.slot){e.preventDefault();useBlock(drag.key)}drop()}}>
            {empty?<span className="addMark"><Plus/></span>:<Art name={val}/>}
            <span className="socketText"><small>{pad(i)}　{g.label}</small>
              <strong>{empty?!s?'待添加':'默认'+(g.items[val]??'自定'):(g.items[val]??'自定')+(s&&g.slot==='shape'&&s.count>1?' ×'+s.count:s&&g.slot==='status'&&s.effect!=='none'?' '+s.duration+'秒':'')}</strong>
            </span></button>
        })}
      </div>
      <div className="row bottomLine">
        {s&&<input className="blockName" key={id+s.name} aria-label="这招名字" maxLength={42} defaultValue={s.name} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
          onBlur={e=>{const name=e.target.value.trim();if(name&&name!==s.name)tweak({name});else e.target.value=s.name}}/>}
        <small aria-live="polite">{!s?'从右侧选一块积木开始，随时可以换。':old?'正在看原版':pending?learning?'继续拼，或直接采用默认搭配':'预览中 · 可继续换积木':notice||'点下方积木即可替换'}</small>
        <span className="grow"/>
        {pending&&<>{session.accepted.skills.some(k=>k.id===id)&&<button aria-pressed={old} onClick={()=>compare(!old)}><Columns2/>{old?'回到预览':'对比原版'}</button>}
          <button onClick={()=>finish(cancel)}>放弃</button><button className="primary" onClick={()=>finish(accept)}><Check/>采用</button></>}
      </div>
    </div>
  </>
}
