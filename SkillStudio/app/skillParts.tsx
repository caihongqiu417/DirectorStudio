import React,{useEffect,useMemo,useState} from 'react'
import {Background,Controls,Handle,MarkerType,Position,ReactFlow,ReactFlowProvider,useReactFlow,useStore,type Connection,type Node,type NodeProps} from '@xyflow/react'
import {Activity,ArrowUpRight,AudioLines,Camera,CircleDot,CornerDownRight,Focus,Footprints,GitBranch,Hourglass,MoveRight,Palette,Route,Sparkles,Target,Waves,Wind,Zap,type LucideIcon} from 'lucide-react'
import {fields,isLocalPattern,modify,type Changes,type Field,type Project} from '../sdk/document.js'
import type {Sequence} from '../sdk/kit.js'
import {CueRuler} from './cueRuler.js'
import {BorrowSkill} from './borrowSkill.js'
import {chainTime} from '../sdk/combat.js'
import {behaviorNames,makeBehavior,type Behavior,type Kind} from '../sdk/behavior.js'
import {createStrike} from '../sdk/fighter.js'
import {createBlockSkill} from '../sdk/blocks.js'
import {attachNode,graphOf,graphRoot,reviseGraph} from '../sdk/board.js'
import type {GraphEdge} from '../sdk/graph.js'
import type {Skill} from '../sdk/model.js'
import './skillParts.css'

type Trigger=GraphEdge['when']
type Props={p:Project,skill:Skill,edges:GraphEdge[],open:(id:string)=>void,update:(fn:()=>Project)=>void,
  time:number,seek:(t:number)=>void,sequence?:Sequence}
type Part={title:string,detail:string,icon:LucideIcon,trigger?:Trigger,edge?:GraphEdge,incoming?:boolean}
const tones={start:'#56dff3',release:'#8ac7ff',finish:'#c8a5ff',contact:'#72efc9',miss:'#ffae85',active:'#ffe697'}
const labels={start:'起手',release:'出手',finish:'收势',contact:'命中',miss:'落空',active:'状态生效'}
const steps={auto:'自动换步',stay:'原地',left:'左脚迈出',right:'右脚迈出'}
const strikes={basic:'普攻',heavy:'重击',rising:'上挑',sweep:'横扫',empowered:'强化普攻'}
const additions={...strikes,flight:'飞行技能',...behaviorNames}
const fmt=(n:number)=>String(+n.toFixed(3))
const index=(p:Project,id:string)=>p.skills.findIndex(q=>q.id===id)+1
const text=(s:Skill,k:Field)=>fields[k].options?.[String(s[k])]??String(s[k]??'')
const triggerNames=(s:Skill,b?:Behavior)=>b?
  {start:'起手',release:'开始',finish:'结束',contact:'选中目标',miss:'无目标',active:'状态生效'}:
  {...labels,finish:s.melee?'接招':'收势'}

// 复用外层的节点工厂。创建与连接一起提交，退一步不会留下孤立的副本。
function follow(p:Project,from:string,when:Trigger,to:string,wait=0){
  if(!to.startsWith('new:'))return attachNode(p,from,when,to,{wait})
  const key=to.slice(4)
  const behavior=Object.hasOwn(behaviorNames,key)?makeBehavior(key as Kind):undefined
  const skill=Object.hasOwn(strikes,key)?createStrike(key as keyof typeof strikes):
    createBlockSkill(behavior?behaviorNames[behavior.kind]:additions.flight)
  if(behavior){skill.sound='off';skill.color=behavior.kind==='shield'?'#9fafff':'#81eed2'}
  return attachNode(p,from,when,{skill,behavior},{wait})
}

// 只投影现有字段和条件边。固定的依赖连线不写入工程，彩色端口负责真实后续。
function describe({skill:s,p,edges}:Props){
  const b=p.graph?.behaviors?.[s.id],local=isLocalPattern(s),names=triggerNames(s,b)
  const next=edges.filter(e=>e.from===s.id),prev=edges.find(e=>e.to===s.id)
  const nodes:Node<Part>[]=[],sources=new Map<Trigger,string>()
  const wires:{id:string,source:string,target:string,branch?:Trigger}[]=[]
  function part(id:string,x:number,y:number,title:string,detail:string,icon:LucideIcon,from?:string,trigger?:Trigger,edge?:GraphEdge){
    nodes.push({id,position:{x:x*184,y:y*78},measured:{width:144,height:57},
      type:'skillPart',data:{title,detail,icon,trigger,edge,incoming:id==='in'}})
    if(trigger)sources.set(trigger,id)
    if(from)wires.push({id:from+'>'+id,source:from,target:id,branch:edge?.when})
  }
  if(prev){
    const parent=p.skills.find(q=>q.id===prev.from)!
    part('in',0,b?0:-.5,'来自第'+index(p,prev.from)+'段',parent.name+' · '+triggerNames(parent,p.graph?.behaviors?.[parent.id])[prev.when],GitBranch,undefined,undefined,prev)
  }
  const affected=b?b.kind==='delay'?'等待结束':b.kind==='launch'||b.kind==='push'?prev?'承接命中目标':'最近的对手':'施法者':
    s.melee&&s.melee.kind!=='sweep'?'前方最近的对手':local?s.zone?'画出的范围':'范围内的角色':text(s,'target')
  if(!b||b.kind!=='delay')part('target',0,b?1:.5,'目标',affected,Target)
  if(b){
    part('start',1,0,'起手','按时间加效果',Hourglass,undefined,'start')
    const travel='travel' in b?b.travel:undefined
    const title=travel==='return'?'回到起点':travel==='through'?'穿身':behaviorNames[b.kind]
    part('behavior',1,1,title,('distance' in b?fmt(b.distance)+' 米 · ':'')+fmt(b.duration)+' 秒',b.kind==='delay'?Hourglass:Footprints,
      b.kind==='delay'?undefined:'target','release')
    part('finish',2,1.94,'结束',fmt(b.duration)+' 秒后',Hourglass,'behavior','finish')
    if(b.kind!=='delay'){
      part('contact',2,0,'选中目标',affected,CircleDot,'behavior','contact')
      part('miss',2,1,'无目标',next.some(e=>e.when==='miss')?'继续后续':'没有后续',Wind,'behavior','miss')
    }
  }else{
    const shade=s.expression?.shade==='ink'?'墨色':'亮色'
    part('look',0,1.5,'外观',shade+' · '+(local?fields.prop.options![s.prop??'none']:text(s,'shape')),Palette)
    part('camera',0,2.5,'镜头',s.cameraKeys?.length?s.cameraKeys.length+' 个机位':text(s,'camera'),Camera)
    wires.push({id:'visual',source:'look',target:'action'},{id:'camera',source:'camera',target:'action'})
    part('charge',1,0,'蓄力',s.charge?fmt(s.release)+' 秒 · 发光':'发光已关',Zap,'look','start')
    part('action',1,1,'动作',(s.melee?s.name:text(s,'action'))+' · '+fmt(s.release)+' 秒',Activity,'target','release')
    part('sound',2,0,'声音',s.sound==='off'?'静音':text(s,'sound')+' · '+Math.round(s.volume*100)+'%',AudioLines,'charge')
    if(local){
      part('zone',2,1,s.melee?'近战范围':'作用范围',fmt(s.area)+' 米'+(s.showRange?' · 提前显示':''),Focus,'action')
      if(s.spin)part('spin',1,2,'旋转',fmt(s.spin)+' 圈/秒',Route,'look')
      else if(s.melee&&!s.animation&&s.action==='sweep'){
        const mode=s.expression?.step??'auto'
        part('step',1,2,'步法',steps[mode]+(mode==='stay'?'':' · '+fmt(s.expression?.stride??1)+'×'),Footprints,'target')
        wires.push({id:'footwork',source:'step',target:'finish'})
      }
    }else{
      part('path',2,1,'飞行轨迹',text(s,'path')+' · '+fmt(s.speed)+' 米/秒',Route,'action')
      if(s.count>1)part('repeat',1,2,'连发',s.count+' 枚 · '+fmt(s.interval)+' 秒',MoveRight,'target')
    }
    part('finish',2,2,s.melee?'接招':'收势',s.melee?fmt(chainTime(s))+' 秒可接':fmt(s.recovery)+' 秒',Hourglass,'action','finish')
    const zone=local?'zone':'path'
    wires.push({id:'charge',source:'charge',target:zone})
    if(s.spin&&local||!local&&s.count>1)wires.push({id:'extra',source:local?'spin':'repeat',target:zone})
    part('trail',3,0,'拖尾',s.tail?fmt(s.trail)+' 秒':'已关闭',Waves,zone)
    part('contact',3,1,'命中',s.effect==='none'?(s.impact?'绽放':'无附加状态'):text(s,'effect'),CircleDot,zone,'contact')
    part('miss',3,2,'落空',next.some(e=>e.when==='miss')?'继续后续':'没有后续',Wind,zone,'miss')
    if(s.effect!=='none'||next.some(e=>e.when==='active'))
      part('active',4,1,'状态生效',s.effect==='none'?'未指定状态':text(s,'effect')+' · '+fmt(s.duration)+' 秒',Sparkles,'contact','active')
  }
  if(prev)wires.push({id:'incoming',source:'in',target:b?'behavior':'action',branch:prev.when})
  // 跨列的条件线在起点右侧转弯，避开组成卡。多条出手线向上排，给状态行留出空间。
  const contact=b||sources.has('active')?0:1
  const count=(key:Trigger)=>next.filter(e=>e.when===key).length
  const hitRow=contact-Math.max(0,count('contact')-1)
  const releaseRow=Math.min(-1,hitRow-1)-Math.max(0,count('release')-1)
  const startRow=releaseRow-Math.max(0,count('start')-(count('release')?0:1))
  const localOrder:Record<Trigger,number>={start:startRow,release:releaseRow,
    contact:hitRow,active:1,miss:b?1:2,finish:b?1.94:2.94}
  let last=-Infinity
  for(const e of next.sort((a,b)=>localOrder[a.when]-localOrder[b.when])){
    const source=sources.get(e.when)
    last=Math.max(last+.96,localOrder[e.when])
    const suffix=p.skills.find(q=>q.id===e.to)!.name
    const timing=e.when==='start'?fmt(e.wait)+' 秒':names[e.when]
    part('to:'+e.to,b?3:sources.has('active')?5:4,last,'接第'+index(p,e.to)+'段',timing+' · '+suffix,CornerDownRight,source,undefined,e)
  }
  return {nodes,wires,sources}
}

type CardData=Part&{picked:boolean,connected:boolean}
function Card({data:d}:NodeProps<Node<CardData>>){
  const tone=d.trigger?tones[d.trigger]:d.edge?tones[d.edge.when]:'#9db9ce'
  return <div className={'partNode'+(d.picked?' selectedPart':'')} style={{'--tone':tone} as React.CSSProperties}>
    {d.connected&&<Handle type="target" position={Position.Left} id="input" isConnectable={!!d.edge&&!d.incoming}
      aria-label={d.edge&&!d.incoming?'接入'+d.title.slice(1):undefined}/>}
    <button className="nodrag" aria-label={d.edge?d.title:d.title+'节点'} title={d.title+' · '+d.detail} aria-pressed={d.picked}>
      <d.icon/><span><b>{d.title}</b><small>{d.detail}</small></span>
    </button>
    {(!d.edge||d.incoming)&&<Handle type="source" position={Position.Right} id="output" isConnectable={!!d.trigger}
      aria-label={d.trigger?d.title+'出口':undefined}/>}
  </div>
}
const nodeTypes={skillPart:Card}

function Diagram({nodes,wires,selected,pick,connect}:ReturnType<typeof describe>&{selected:string,pick:(id:string)=>void,connect:(c:Connection)=>void}){
  const flow=useReactFlow()
  const size=useStore(state=>state.width+'x'+state.height)
  const key=nodes.map(n=>n.id+'@'+n.position.x+','+n.position.y).join('|')
  useEffect(()=>{
    const ticket=requestAnimationFrame(()=>void flow.fitView({padding:.09,minZoom:.3,maxZoom:1.22}))
    return ()=>cancelAnimationFrame(ticket)
  },[key,flow,size])
  const cards=useMemo(()=>nodes.map(n=>({...n,data:{...n.data,picked:n.id===selected,
    connected:wires.some(w=>w.target===n.id)||!!n.data.edge&&!n.data.incoming}})),[nodes,wires,selected])
  const lines=useMemo(()=>wires.map(w=>{
    const stroke=w.branch?tones[w.branch]:w.target===selected||w.source===selected?'#a1c6e5':'#4c6579'
    return {...w,sourceHandle:'output',targetHandle:'input',
      type:w.branch?'smoothstep':'default',pathOptions:{offset:16,stepPosition:0,borderRadius:7},
      style:{stroke,strokeWidth:w.branch?2.5:1.7,strokeDasharray:w.branch?undefined:'4 3'},
      markerEnd:{type:MarkerType.ArrowClosed,color:stroke},interactionWidth:16}
  }),[wires,selected])
  return <ReactFlow nodes={cards} edges={lines} nodeTypes={nodeTypes} colorMode="dark" fitView minZoom={.3} maxZoom={2} nodesDraggable={false}
    elementsSelectable={false} deleteKeyCode={null} connectOnClick onConnect={connect} onEdgeClick={(_,e)=>pick(e.id==='incoming'?'in':e.target)} onNodeClick={(_,n)=>pick(n.id)}>
    <Background gap={19} size={1} color="#35485b"/><Controls showInteractive={false}/>
  </ReactFlow>
}

function numeric(label:string,value:number,[min,max,step,unit]:[number,number,number,string],set:(n:number)=>void,disabled=false){
  return <label key={label+value}>{label}<input type="number" aria-label={label} defaultValue={+value.toFixed(5)} min={min} max={max} step={step} disabled={disabled}
    onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
    onBlur={e=>{const el=e.currentTarget,n=el.valueAsNumber;el.value=String(+value.toFixed(5));if(n!==+value.toFixed(5))set(n)}}/><small>{unit}</small></label>
}
function option(label:string,value:string,choices:Record<string,string>,set:(v:string)=>void){
  return <label key={label}>{label}<select aria-label={label} value={value} onChange={e=>set(e.target.value)}>
    {Object.entries(choices).map(([key,name])=><option key={key} value={key}>{name}</option>)}
  </select></label>
}
function color(label:string,value:string,set:(v:string)=>void){
  return <label key={label}>{label}<input type="color" aria-label={label} value={value} onChange={e=>set(e.target.value)}/></label>
}

export function SkillParts(props:Props){
  const {skill:s,p,edges,open,update}=props
  const b=p.graph?.behaviors?.[s.id],first=b?'behavior':'action'
  const [choice,pick]=useState(first)
  const tree=useMemo(()=>describe(props),[p,s,edges])
  const selected=tree.nodes.find(n=>n.id===choice)??tree.nodes.find(n=>n.id===first)!
  const {id,data:{title,edge,incoming,trigger}}=selected
  const save=(patch:Changes)=>update(()=>modify(p,s.id,patch))
  const feel=s.expression??{amplitude:1,weight:1,shade:'light'}
  const expression=(v:Partial<typeof feel>)=>save({expression:{...feel,...v}})
  const links=(list:GraphEdge[])=>update(()=>reviseGraph(p,list,graphOf(p).positions))
  const changeEdge=(edge:GraphEdge,patch:Partial<GraphEdge>)=>links(edges.map(e=>e===edge?{...edge,...patch}:e))
  function connect(c:Connection){
    const when=tree.nodes.find(n=>n.id===c.source)?.data.trigger
    const to=tree.nodes.find(n=>n.id===c.target)?.data
    if(when&&to?.edge&&!to.incoming&&when!==to.edge.when)changeEdge(to.edge,{when})
  }
  function field(k:Field,label=fields[k].label){
    const f=fields[k],value=s[k]
    const set=(v:unknown)=>{
      if(k==='release'&&s.melee)save({release:Number(v),melee:{...s.melee,chain:+(Number(v)+chainTime(s)-s.release).toFixed(5)}})
      else save({[k]:v})
    }
    if(f.options)return option(label,String(value??'none'),f.options,set)
    if(f.limits)return numeric(label,Number(value),f.limits,set)
    if(f.type==='color')return color(label,String(value),set)
    if(f.type==='boolean')return <label key={k}>{label}<input type="checkbox" aria-label={label} checked={!!value} onChange={e=>set(e.target.checked)}/></label>
    return null
  }
  function tint(key:'charge'|'trail'|'impact',label:string){
    const set=(v?:string)=>save({look:{...s.look,[key]:v}})
    return <>{color(label,s.look?.[key]??s.color,set)}
      {s.look?.[key]&&<button onClick={()=>set()}>跟随主色</button>}</>
  }
  function camera(){
    const keys=s.cameraKeys??[]
    return <>{field('camera')}<p>切到「演出」回看。{keys.length?'已记录的机位优先。':''}</p>
      {keys.map((k,i)=><details key={i}>
        <summary>机位 {i+1} · {Math.round(k.at*p.fps)} 帧</summary>
        {numeric('时间',k.at,[0,14400,1/p.fps,'秒'],at=>save({cameraKeys:keys.map(q=>q===k?{...q,at}:q)}))}
        {(['eye','focus'] as const).map(name=>(['x','y','z'] as const).map(axis=>
          numeric((name==='eye'?'相机 ':'看向 ')+axis,k[name][axis],[-150,150,.1,'米'],n=>save({
            cameraKeys:keys.map(q=>q===k?{...q,[name]:{...q[name],[axis]:n}}:q)}))))}
      </details>)}</>
  }
  function behavior(){
    if(!b)return null
    const set=(key:string,n:number)=>update(()=>{
      if(p.locks.some(l=>l.id===s.id&&l.part==='casting'))throw Error('释放规则已锁定')
      if(!Number.isFinite(n))throw Error('请填入数字')
      return {...p,graph:{...p.graph!,behaviors:{...p.graph!.behaviors,[s.id]:{...b,[key]:n}}}}
    })
    return <>
      {numeric('行为时长',b.duration,[.01,15,.01,'秒'],n=>set('duration',n))}
      {'distance' in b&&numeric('移动距离',b.distance,[0,24,.1,'米'],n=>set('distance',n))}
      {b.kind==='launch'&&numeric('击飞高度',b.height,[0,6,.1,'米'],n=>set('height',n))}
    </>
  }
  function settings(){
    if(edge){
      const source=p.skills.find(q=>q.id===edge.from)!,dest=p.skills.find(q=>q.id===edge.to)!
      const behavior=p.graph?.behaviors?.[source.id]
      const names=triggerNames(source,behavior)
      const choices=Object.fromEntries((Object.keys(names) as Trigger[]).filter(k=>k===edge.when||
        (k!=='active'||!behavior&&source.effect!=='none')&&(behavior?.kind!=='delay'||k==='finish'||k==='release'||k==='start')).map(k=>[k,names[k]]))
      return <>
        {option('触发时机',edge.when,choices,v=>changeEdge(edge,{when:v as Trigger}))}
        {numeric('等待秒数',edge.wait,[0,15,.1,'秒'],wait=>changeEdge(edge,{wait}))}
        {edge.when==='start'&&<p>从这招开始算，第 {Math.round(edge.wait*p.fps)} 帧触发。{!edge.passive&&!p.graph?.behaviors?.[dest.id]?'新动作会等到能接招时再出手。':'和原动作一起播放。'}</p>}
        {!dest.melee&&!p.graph?.behaviors?.[dest.id]&&<label>同时播放<input type="checkbox" checked={edge.passive}
          onChange={e=>changeEdge(edge,{passive:e.target.checked})}/></label>}
        <div className="partActions">
          <button onClick={()=>open(incoming?edge.from:edge.to)}>查看{incoming?'前':'后'}一段<ArrowUpRight/></button>
          <button onClick={()=>links(edges.filter(e=>e!==edge))}>断开</button>
        </div>
      </>
    }
    switch(id){
      case 'target':return b?<p>{selected.data.detail} · 由行为和上游命中决定。</p>:<>
        {isLocalPattern(s)?<p>{selected.data.detail}，点击范围节点改大小。</p>:<>{field('target')}{field('range')}{['enemy','ally'].includes(s.target)&&field('sort')}</>}
        {field('cooldown')}</>
      case 'behavior':return behavior()
      case 'camera':return camera()
      case 'step':return <>
        {option('步法',feel.step??'auto',steps,step=>expression({step:step as keyof typeof steps}))}
        {numeric('步幅',feel.stride??1,[.4,1.1,.1,'倍'],stride=>expression({stride}),feel.step==='stay')}
        <p>{feel.step==='stay'?'这招留在原地，换回迈步时会保留之前的步幅。':'只改变这招的脚步，命中范围和出手时间不变。'}</p>
      </>
      case 'action':return <>{field('release','出手时间')}
        {s.animation?numeric('动作速度',s.animation.speed,[.25,3,.05,'倍'],speed=>save({animation:{...s.animation!,speed}})):<>
          {numeric('动作幅度',feel.amplitude,[.4,1.8,.2,'倍'],amplitude=>expression({amplitude}))}
          {numeric('打击力度',feel.weight,[.4,1.8,.2,'倍'],weight=>expression({weight}))}
          {!s.melee&&!s.spin&&field('action')}</>}{field('hand')}</>
      case 'look':return <>
        {option('特效明暗',feel.shade,{light:'亮色',ink:'墨色'},shade=>expression({shade:shade as typeof feel.shade}))}
        {field('prop')}{!isLocalPattern(s)&&field('shape')}{field('color')}{field('accent')}{field('body')}{field('size')}{field('glow')}</>
      case 'charge':return <>{field('charge')}{field('release','出手时间')}{tint('charge','蓄力颜色')}</>
      case 'trail':return <>{field('tail')}{field('trail')}{tint('trail','拖尾颜色')}</>
      case 'sound':return <>{field('sound','声音类型')}{field('volume')}</>
      case 'zone':return <>{field('area',s.melee?'近战范围':'作用范围')}{field('showRange')}</>
      case 'spin':return <>{field('spin')}{field('duration')}{s.propScale!==undefined&&field('propScale')}</>
      case 'path':return <>{field('path')}{field('speed')}{field('bend')}{field('lift')}{field('radius')}{field('count')}{s.count===1&&field('interval')}</>
      case 'repeat':return <>{field('count')}{field('interval')}</>
      case 'finish':return b?behavior():<>{s.melee&&numeric('接招时间',chainTime(s),[s.release,s.release+s.recovery,.01,'秒'],
        chain=>update(()=>{
          if(!Number.isFinite(chain)||chain<s.release||chain>s.release+s.recovery)throw Error('接招时间要在出手和收势之间')
          return modify(p,s.id,{melee:{...s.melee!,chain}})
        }))}{field('recovery')}</>
      case 'contact':return b?<p>这个行为选中了目标时，执行相连的后续。</p>:
        <>{field('effect','命中状态')}{field('impact')}{!isLocalPattern(s)&&field('area')}{tint('impact','命中颜色')}</>
      case 'active':return <>{field('effect','命中状态')}{field('duration')}{field('stacks')}{field('status')}</>
      case 'miss':return <p>{b?'没有选中目标':'没有命中有效目标'}时，执行这里连出的后续。</p>
    }
  }
  const root=graphRoot(p,s.id)
  const choices=p.skills.filter(q=>q.id!==root&&!edges.some(e=>e.to===q.id))
  return <div data-skill-parts={s.id} className="partsWorkspace">
    <div className="partsWithRuler">
      <CueRuler {...props} pick={pick} selected={id}
        add={(key,wait)=>update(()=>follow(p,s.id,'start','new:'+key,wait))}
        move={(e,wait)=>changeEdge(e,{wait})}/>
      <ReactFlowProvider><Diagram {...tree} selected={id} pick={pick} connect={connect}/></ReactFlowProvider>
    </div>
    <section className="partsInspector" key={id}>
      <h3>{title}<small>{selected.data.detail}</small></h3>
      {settings()}
      {trigger&&<div className="partLinks">
        {edges.filter(e=>e.from===s.id&&e.when===trigger).map(e=><button key={e.to} onClick={()=>pick('to:'+e.to)}>
          <CornerDownRight/>第 {index(p,e.to)} 段 · {p.skills.find(q=>q.id===e.to)?.name}</button>)}
        <label>接到<select aria-label="接到" value="" disabled={p.skills.length>=16&&!choices.length} onChange={e=>{
          const to=e.target.value
          if(to)update(()=>follow(p,s.id,trigger,to))
        }}>
          <option value="" disabled>选择后续</option>
          {choices.length>0&&<optgroup label="已有起点">{choices.map(q=><option key={q.id} value={q.id}>{index(p,q.id)} · {q.name}</option>)}</optgroup>}
          {p.skills.length<16&&<optgroup label="新增并接上">{Object.entries(additions).map(([k,label])=>
            <option key={k} value={'new:'+k}>新增{label}</option>)}</optgroup>}
        </select></label>
        <BorrowSkill p={p} from={s.id} when={trigger} update={update}/>
        <p>{p.skills.length>=16?'已到 16 段，可断开已有连线再重新接。':
          edges.some(e=>e.from===s.id)?'点后续节点改条件，或拖彩点到它的左侧。':'选一个后续，再点新节点查看和修改。'}</p>
      </div>}
      <div className="partLegend"><span>组成</span><span>可改触发条件</span></div>
    </section>
  </div>
}
