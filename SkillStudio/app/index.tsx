import React,{useEffect,useReducer,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Aperture,Box,Check,ChevronLeft,ChevronRight,Clock3,Copy,Eye,EyeOff,Film,FolderOpen,Grip,ImagePlus,
  Layers3,Maximize2,Minimize2,MousePointer2,Orbit,PanelRight,Pause,Play,Plus,Redo2,RefreshCw,RotateCcw,Save,Send,
  Settings2,Sparkles,Star,Sun,Trash2,Undo2,UserRound,UsersRound,Volume2,Wand2,Workflow,X,ArrowDownToLine,Columns2} from 'lucide-react'
import {createSkill,emptyProject,Session,groups,parts,fields,modify,timeline,changes,projectSchema,
  type Part,type Project,type Changes,type Field} from '../sdk/document.js'
import {literals,samples,describeChain,type Proposal,type Request} from '../sdk/author.js'
import {impactEdit,splitImpact} from '../sdk/impactEdit.js'
import type {Skill,Frame} from '../sdk/model.js'
import {createRuntime,type Runtime} from '../sdk/runtime.js'
import {Inspector,CastPanel} from './panel.js'
import {Sound} from './audio.js'
import {View,type ViewInput,type Camera} from './view.js'
import {reference,save,openProject,pack,download} from './files.js'
import {prepare} from './attachments.js'
import {record} from './movie.js'
import {Reference,type Pins} from './reference.js'
import './style.css'
import {BlockDesk} from './blocks.js'
import type {BlockSlot} from '../sdk/blocks.js'
import './blocks.css'
import {Blueprint} from './blueprint.js'
import {graphOf,removeNode,reviseGraph} from '../sdk/board.js'
import {createBlockSkill} from '../sdk/blocks.js'
import {Sketch} from './sketch.js'
import {exampleTrack} from './soundtrack.js'
import {graphRoot} from '../sdk/board.js'
import {drawChange,type Stroke} from '../sdk/drawing.js'

import {recent,remember} from './recent.js'
import {inDirector,useDirectorEditor} from './directorEditor.js'
const partIcon={action:UserRound,body:Box,trail:Orbit,impact:Sun,status:Layers3,casting:MousePointer2,stage:Volume2}
const modes:Record<Camera,string>={wide:'全身',top:'俯视',near:'近景',back:'反面',film:'演出'}
const labels={charge:'起势',flight:'出手',impact:'最晚抵达',end:'结束'}
const tracking=new URLSearchParams(location.search).has('review')
const hostId=new URLSearchParams(location.search).get('session')
const hostPath='/api/sessions/'+encodeURIComponent(hostId??'')
async function hostConnection(data?:Project){
  const res=await fetch(hostPath,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
  const result=await res.json()
  if(!res.ok)throw Error(result.error??'无法连接宿主')
  return result
}
function Workbench({runtime,source}:{runtime:Runtime;source:Project}){
  const [session,swap]=useState(()=>new Session(source)),[,force]=useReducer(x=>x+1,0)
  const writes=useRef(0)
  const [returned,submit]=useState(false)
  const params=new URLSearchParams(location.search)
  const [building,build]=useState(()=>params.has('blocks')||params.has('graph')||(!tracking&&!params.has('pro')))
  const [diagram,graph]=useState(()=>!params.has('blocks'))
  const [drawing,drawOn]=useState(false),[strokes,ink]=useState<Stroke[]>([]),[inkVersion,resetInk]=useReducer(x=>x+1,0)
  function clearInk(){ink([]);drawOn(false);resetInk()}
  // The stage canvas stays mounted when switching workspaces.
  const [selection,select]=useState(session.current.previewEntry??session.current.skills[0]?.id??'')
  const [panel,setPanel]=useState<Part|'actors'|null>(null),[actorId,actor]=useState(1)
  const [old,compare]=useState(false),[full,maximise]=useState(false),[layout,side]=useState(false)
  const assembling=building&&!full
  const [showLibrary,library]=useState(true),[draw,pen]=useState(false),[scope,limit]=useState(false)
  const [camera,changeCamera]=useState<Camera>('wide'),[fx,effects]=useState(true),[high,quality]=useState(true)
  const [t,setT]=useState(0),[playing,play]=useState(false),[speed,rate]=useState(1),[loop,repeat]=useState(false)
  const [text,write]=useState(''),[images,ref]=useState<string[]>([]),[message,tell]=useState(''),[notice,notify]=useState('')
  const [service,status]=useState<{model?:string;vision?:boolean;remote?:boolean}>({})
  const [referenceFile,sourceFile]=useState<File>(),[pins,pin]=useState<Pins>({}),[inspecting,inspect]=useState(false)
  function clearReference(){sourceFile(undefined);ref([]);pin({});inspect(false)}
  const [busy,work]=useState(false),[frame,setFrame]=useState<Frame>({shots:[],contacts:[],statuses:[]})
  const [loaded,ready]=useState(false),[candidate,setCandidate]=useState<{values:Changes;provider:string;rev:number;id:string}|null>(null)
  const [chain,linked]=useState('')
  const [settings,options]=useState(false)
  const [scoring,scorePanel]=useState(false),[score,arrangeTrack]=useState(exampleTrack)
  const recorder=useRef<AbortController|null>(null)
  const [percent,progress]=useState(-1)
  async function film(){
    if(!view.current||recorder.current)return
    pause();progress(0);tell('')
    recorder.current=new AbortController()
    try{await record(view.current,live.current,timelineEnd,progress,recorder.current.signal)}
    catch(e){if(!recorder.current.signal.aborted)msg(e)}
    finally{recorder.current=null;progress(-1)}
  }
  const canvas=useRef<HTMLCanvasElement>(null),view=useRef<View|null>(null),sound=useRef(new Sound())
  const abort=useRef<AbortController|null>(null),file=useRef<HTMLInputElement>(null),media=useRef<HTMLInputElement>(null)
  const acc=session.accepted,p=session.current,preview=old?acc:p
  const s=p.skills.find(k=>k.id===selection)??p.skills[0]
  const shown=old?acc.skills.find(k=>k.id===s?.id):s
  const [measurement,measure]=useState<{s:Skill;p:Project;last:number;span:number}>()
  const measured=measurement?.s===s&&measurement?.p===p?measurement:undefined
  const span=measured?.span??(s?timeline(s,p.actors,p.aim).span:1)
  const timelineEnd=Math.ceil(span*p.fps)
  const currentFrame=Math.min(Math.round(t*p.fps),timelineEnd)
  const before=s?acc.skills.find(k=>k.id===s.id):undefined
  const delta=s&&before?changes(before,s):[]
  const restrict=scope&&panel&&panel!=='actors'?panel:undefined
  const state:ViewInput={project:preview,skill:shown,time:t,camera,showFx:fx,highlight:panel==='actors'?actorId:undefined,drawPath:draw&&!old,high,offset:panel&&!full?(layout?-1:1):0}
  const live=useRef(state);live.current=state
  const latest=useRef({span,t,playing,speed,loop,fps:p.fps});latest.current={span,t,playing,speed,loop,fps:p.fps}
  const msg=(e:unknown)=>tell(e instanceof Error?e.message:String(e))
  const hold=useRef<{slot:BlockSlot,until:number}|null>(null)
  const pause=()=>{hold.current=null;play(false);sound.current.stop()}
  function seek(second:number){pause();setT(Math.max(0,Math.min(span,Math.round(second*p.fps)/p.fps)))}
  function start(at=0){
    hold.current=null
    sound.current.start()
    setT(at);play(true)
  }
  function switchMode(on:boolean,part:typeof panel=null){
    build(on);show(part);options(false);clearInk()
    if(on){effects(true);repeat(false);rate(1)}
  }
  function blockPreview(id:string,slot?:BlockSlot){
    pause();select(id);force();compare(false);setCandidate(null);tell('');notify('')
    const q=session.current.skills.find(k=>k.id===id)
    if(!q){setT(0);return}
    if(!slot){setT(0);return}
    effects(true)
    const action=slot==='action',flying=slot==='shape'||slot==='path'
    start(action?0:Math.max(0,q.release-.1))
    hold.current={slot,until:action?q.release+.04:flying?q.release+.46:Infinity}
  }
  function show(part:typeof panel){
    setPanel(part);pen(false)
    if(part===null||part==='actors')limit(false)
  }
  function cache(project:Project){
    if(hostId||inDirector)return
    const serial=++writes.current
    remember(project).then(()=>{if(writes.current===serial)notify('已自动保存在这台电脑')},
      ()=>{if(writes.current===serial){notify('尚未自动保存');tell('无法写入本机缓存，请用「保存」另存工程')}})
  }
  function persist(){
    compare(false);setCandidate(null);force()
    cache(session.accepted)
  }
  function propose(next:Project){
    try{
      session.propose(next);force();compare(false);tell('');setCandidate(null)
    }catch(e){msg(e)}
  }
  function edit(patch:Changes){
    if(!s)return
    try{
      const next=modify(p,s.id,patch)
      propose(next)
      if(!playing&&!('cameraKeys' in patch)){
        const q=next.skills.find(x=>x.id===s.id)!
        const {last}=timeline(q,next.actors,next.aim)
        const point=panel==='status'?last+.03:panel==='impact'?last-.18:panel==='action'?q.release*.84:q.release+Math.min(.55,(last-q.release)*.52)
        if(t===0||t>last+.7||panel==='status'||panel==='impact'||panel==='action')setT(Math.max(0,point))
      }
    }catch(e){msg(e)}
  }
  function choose(skill:Skill){
    select(skill.id);pause();setT(0);setCandidate(null);notify('')
    if(panel==='actors')show(null)
  }
  function create(skill=createSkill()){
    if(p.skills.length>=16){tell('本工程最多编排 16 个技能');return}
    propose({...p,skills:[...p.skills,skill]});choose(skill);show('body');start()
  }
  function accept(){
    session.accept();persist();notify(inDirector?'已采用 · 可保存工程':hostId?'已采用 · 可回传给宿主':'已采用 · 正在保存')
  }
  function discard(){
    pause();session.cancel();setT(0);persist();notify('')
    if(!acc.skills.some(k=>k.id===selection)){select(acc.skills[0]?.id??'');show(null)}
  }
  function load(next:Project,confirmed=false){
    if(!confirmed&&(p.skills.length||session.pending)&&!confirm('替换当前工程？请先另存需要保留的版本。'))return
    abort.current?.abort();pause();show(null);compare(false);setCandidate(null);setT(0);notify('');tell('')
    swap(new Session(next));select(next.previewEntry??next.skills[0]?.id??'');clearReference();clearInk();write('')
    cache(next)
    return true
  }
  useDirectorEditor(session,busy||percent>=0,next=>load(next,true))
  function applyProposal(base:Skill,creating:boolean,value:Proposal){
    const merged=modify(creating?{...p,skills:[...p.skills,base]}:p,base.id,value.values)
    session.propose(merged);force();compare(false);select(base.id);setCandidate(null)
    if(!building&&(creating||!panel))show('body')
    start();notify([value.provider,...value.notes].join(' · '))
  }
  async function generate(prompt=text,asNew=false){
    if(busy)return
    if(!prompt.trim()&&!images.length){tell('写下想法，或者添加一张参考图');return}
    if(images.length&&!service.vision&&!Object.keys(pins).length){inspect(true);return}
    const creating=asNew||!s
    if(creating&&p.skills.length>=16){tell('技能数量已满');return}
    tell('');setCandidate(null)
    const base=creating?building&&diagram?createBlockSkill('新构想'):createSkill('新构想'):s
    const style=!images.length?splitImpact(prompt):undefined
    const input:Request={text:style?.text??(prompt.trim()||'参考画面设计一个技能'),base,creating,only:creating?undefined:restrict,images}
    let local:Changes
    try{
      const direct=!creating&&!images.length&&impactEdit(p,prompt,base.id)
      if(direct){session.propose(direct.project);select(direct.selectedId);force();compare(false);start();return}
      if(creating&&!images.length){
        const chain=describeChain(input.text)
        const combo=style?chain?.map(style.apply):chain
        if(combo){
          if(p.skills.length+combo.length>16)throw Error('加上这套组合将超过工程的 16 招上限')
          const expanded={...p,skills:[...p.skills,...combo]}
          session.propose(p.graph?reviseGraph(expanded,[...p.graph.edges,...graphOf({...p,graph:undefined,skills:combo}).edges],p.graph.positions):expanded);force();compare(false)
          choose(combo[0]);show(null);start()
          notify('已拆成 '+combo.length+' 招 · 点选任意一招，在规则中调整联动')
          return
        }
      }
      local=literals(input)
      if(style)local.expression=style.apply(base).expression
    }catch(e){msg(e);return}
    const fixed=Object.fromEntries(Object.entries(pins).filter(([k])=>!input.only||fields[k as Field].group===input.only))
    const manuallyPicked=Object.keys(fixed).length>0
    if(images.length&&manuallyPicked&&!service.vision){
      try{applyProposal(base,creating,{values:{...local,...fixed},provider:'本机取样',notes:['已套用指定的参考值']})}catch(e){msg(e)}
      return
    }
    let rev=session.revision
    const canPreview=!images.length&&Object.keys(local).length>0
    try{
      if(canPreview){
        if(creating)local.name=(local.color?'流光':'初绘')+' · '+(fields.shape.options![local.shape??base.shape])
        applyProposal(base,creating,{values:local,notes:[],provider:'即时草案'})
        rev=session.revision
        if(!service.model||!creating&&/^只(?:把|改|让|将|要|调)/.test(input.text)||building&&diagram&&
          (local.pattern||local.prop||(local.shape&&local.path))&&!images.length)return
      }
      work(true)
      const handler=new AbortController();abort.current=handler
      const res=await fetch('/api/design',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),signal:handler.signal})
      const reply=await res.json()
      if(handler.signal.aborted)return
      if(!res.ok)throw Error(reply.error||'没有收到完整方案')
      if(session.revision!==rev){notify('保留了你的新修改，旧的生成结果未应用');return}
      if(!canPreview)applyProposal(base,creating,{...reply,values:{...reply.values,...fixed}})
      else{
        const draft=session.current.skills.find(k=>k.id===base.id)!
        const changed=changes(draft,{...draft,...reply.values})
        if(changed.length||reply.values.form)setCandidate({values:reply.values,provider:reply.provider,rev,id:base.id})
        else notify('即时草案与模型建议一致')
      }
    }catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))msg(e)}
    finally{work(false)}
  }
  function useSuggestion(){
    if(!candidate||session.revision!==candidate.rev||candidate.id!==s?.id)return
    try{propose(modify(p,s.id,candidate.values));notify(candidate.provider);start()}catch(e){msg(e)}
  }
  const hooks=useRef({pick:(_kind:Part|'actor',_id?:number,_skill?:string,_time?:number)=>{},move:(_id:number,_pos:Project['aim'])=>{},curve:(_bend:number,_lift:number)=>{}})
  hooks.current={
    pick(kind,id,skill,time){
      if(building){if(kind==='actor')actor(id!);return}
      if(kind==='actor'){actor(id!);show('actors');return}
      pause()
      if(skill&&skill!==s?.id){select(skill);setT(time??0);setCandidate(null)}
      show(kind);limit(true)
    },
    move(id,pos){
      if(!id&&s?.target!=='ground')return
      pause()
      propose(!id?{...p,aim:pos}:{...p,actors:p.actors.map(a=>a.id===id?{...a,pos}:a)})
    },
    curve(bend,lift){pause();edit({path:'arc',bend,lift})}
  }
  useEffect(()=>{
    fetch('/api/status').then(r=>r.json()).then(status).catch(()=>{})
    const v=new View(canvas.current!,runtime,{pick:(...args)=>hooks.current.pick(...args),move:(...args)=>hooks.current.move(...args),
      curve:(...args)=>hooks.current.curve(...args),loaded:()=>ready(true),error:tell,
      measured:(s,p,last,span)=>measure({s,p,last,span}),
      linked:(names,reason)=>linked([names.join(' → '),reason].filter(Boolean).join(' · '))})
    view.current=v;let handle=0,last=0,lastT=-1,lastSkill='',lastInfo=''
    const step=(now:number)=>{
      if(recorder.current){last=now;handle=requestAnimationFrame(step);return}
      const l=latest.current,q=live.current
      try{
        if(l.playing&&v.actors.size===q.project.actors.length){
          const dt=last?Math.min(.3,(now-last)/1000):0
          const next=l.t+dt*l.speed
          if(next>=l.span){setT(l.loop?0:l.span);if(!l.loop)play(false)}
          else setT(next)
        }
        const snapped={...q,time:Math.round(q.time*l.fps)/l.fps}
        const f=v.draw(snapped)
        const point=hold.current
        if(point&&l.playing){
          const firstHit=f.contacts[0]?.time
          if(firstHit!=null)point.until=Math.min(point.until,firstHit+(point.slot==='status'?.4:.18))
          if(q.time>=point.until){setT(point.until);pause()}
        }
        const info=JSON.stringify([f.contacts,f.statuses])
        if(info!==lastInfo){setFrame(f);lastInfo=info}
        if(q.skill&&l.playing){
          const from=lastSkill===q.skill.id&&lastT<=q.time?lastT:0
          if(q.project.soundtrack&&v.sequence)sound.current.arranged(q.project.soundtrack,v.sequence,q.time,l.speed)
          else if(v.sequence){for(const layer of v.layers)if(!layer.cast.behavior)sound.current.cue(layer.cast.skill,layer.frame,Math.max(0,from-layer.cast.start),layer.time)}
          else sound.current.cue(q.skill,f,from,q.time)
        }
        lastT=q.time;lastSkill=q.skill?.id??''
      }catch(e){pause();msg(e)}
      last=now;handle=requestAnimationFrame(step)
    }
    handle=requestAnimationFrame(step)
    if(tracking)Object.assign(window,{review:{
      combat:(frame:number,target?:number)=>{
        const time=frame/latest.current.fps
        const f=v.draw({...live.current,time},true)
        return {...v.performanceAt(target),time,contacts:f.contacts,motion:f.motion,
          casts:v.sequence?.casts.map(c=>({id:c.skill.id,name:c.skill.name,kind:c.skill.melee?.kind??c.behavior?.kind,start:c.start,release:c.skill.release,targets:c.targets,contacts:c.contacts}))}
      },
      sketch:()=>{const {caster,tip}=v.sketchContext();return {caster,tip}},
      sample:(i:number)=>{const v2={...live.current,time:i/latest.current.fps};const result=v.draw(v2,true);return {frame:result,image:v.canvas.toDataURL('image/jpeg',.96)}},
      state:()=>({data:live.current,ready:v.actors.size===live.current.project.actors.length,frame:v.frame}),
      project:(id:number)=>{const a=v.actors.get(id)!.actor.point('chest').project(v.camera),r=v.canvas.getBoundingClientRect();return [r.left+(a.x+1)*r.width*.5,r.top+(1-a.y)*r.height*.5]}
    }})
    return ()=>{cancelAnimationFrame(handle);abort.current?.abort();v.dispose();sound.current.dispose()}
  },[])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(recorder.current){if(e.key==='Escape')recorder.current.abort();return}
      if((e.target as HTMLElement).matches('input,textarea,select,button'))return
      if(e.key==='Escape'){maximise(false);show(null);options(false);scorePanel(false);clearInk()}
      if(e.code==='Space'&&s){e.preventDefault();if(playing)pause();else start(t>=span?0:t)}
      if(e.key==='ArrowRight')seek(t+1/p.fps)
      if(e.key==='ArrowLeft')seek(t-1/p.fps)
      if(!session.pending&&!assembling&&e.ctrlKey&&e.key==='z'){session.undo();persist()}
      if(e.ctrlKey&&e.key==='s'&&!session.pending){e.preventDefault();save(acc)}
      if(s&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&'wasd'.includes(e.key)&&e.key.length===1){
        const pos={...p.actors[0].pos}
        pos.x+=e.key==='a'?-.25:e.key==='d'?.25:0;pos.z+=e.key==='w'?-.25:e.key==='s'?.25:0
        if(Math.hypot(pos.x,pos.z)<8)hooks.current.move(p.actors[0].id,pos)
      }
    }
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
  })
  const active=frame.statuses.map(st=>'#'+st.target+' '+(st.active?fields.effect.options![st.effect]:st.stacks+' 层')).join(' · ')
  const board=diagram||!!p.graph
  return <main className={['desk',layout?'flip':'',full?'focus':'',assembling?(board?'graphDesk':'assembling'):''].join(' ')}>
    <header>
      <div className="brand"><span className="sigil"><Sparkles/></span><strong>星织</strong><span>技能工坊</span></div>
      <div className="modeSwitch">
        <button aria-pressed={building&&board} onClick={()=>{graph(true);switchMode(true)}}><Workflow/>技能蓝图</button>
        {!p.graph&&params.has('blocks')&&<button aria-pressed={building&&!board} onClick={()=>{graph(false);switchMode(true)}}><Grip/>拼积木</button>}
        <button aria-pressed={!building} onClick={()=>switchMode(false)}><Wand2/>AI 与精修</button>
      </div>
      <button className="icon" title="新建空工程" aria-label="新建空工程" onClick={()=>load(emptyProject())}><Plus/></button>
      <button className="icon" title="打开工程" aria-label="打开工程" onClick={()=>file.current?.click()}><FolderOpen/></button>
      <input type="file" hidden accept=".skillproject,.skillpack,.json" ref={file} onChange={async e=>{
        const f=e.target.files?.[0];e.target.value=''
        if(f)try{
          let note=''
          const next=await prepare(await openProject(f,n=>note=n))
          if(load(next)&&note)tell(note)
        }catch(x){msg(x)}
      }}/>
      {p.sketchSource&&<button onClick={()=>download('笔迹原稿.json',p.sketchSource!)}>取回原稿</button>}
      <div className="sep"/>
      <button aria-label="撤销" title="撤销上次采用" disabled={session.pending||!session.canUndo} className="icon" onClick={()=>{session.undo();persist();seek(0)}}><Undo2/></button>
      <button aria-label="重做" title="重做" disabled={session.pending||!session.canRedo} className="icon" onClick={()=>{session.redo();persist();seek(0)}}><Redo2/></button>
      <div className="grow"/>
      {assembling&&board&&<button disabled={!s} aria-pressed={scoring} onClick={()=>{arrangeTrack(p.soundtrack??exampleTrack);scorePanel(!scoring);options(false)}}><Volume2/>声音</button>}
      <button onClick={()=>{switchMode(false,panel==='actors'?null:'actors');actor(p.actors[0].id)}} aria-pressed={panel==='actors'}><UsersRound/>试验场</button>
      <button className="icon" title="工作区布局" aria-label="工作区布局" onClick={()=>options(!settings)}><Settings2/></button>
      <button onClick={film} disabled={!shown||session.pending||!loaded} title="按作品帧率导出带声音的视口录像"><Film/>录像</button>
      <button disabled={session.pending} title={session.pending?'先采用或放弃预览':'另存可编辑工程'} onClick={()=>save(acc)}><Save/>保存</button>
      <button className="primary" disabled={session.pending||!s} onClick={()=>pack(acc).catch(msg)}><ArrowDownToLine/>导出</button>
      {hostId&&<button className="primary" disabled={session.pending||returned} onClick={()=>hostConnection(acc).then(()=>submit(true)).catch(msg)}><Check/>{returned?'已回传':'回传宿主'}</button>}
      {settings&&<div className="settings sheet"><div className="row split"><h2>工作区</h2><button aria-label="关闭设置" className="icon" onClick={()=>options(false)}><X/></button></div>
        <label className="selectField">技能列表<input type="checkbox" checked={showLibrary} onChange={e=>library(e.target.checked)}/></label>
        <label className="selectField">属性面板靠左<input type="checkbox" checked={layout} onChange={e=>side(e.target.checked)}/></label>
        <label className="selectField">高品质泛光<input type="checkbox" checked={high} onChange={e=>quality(e.target.checked)}/></label>
        <small>{service.model?(service.remote?'服务端 · ':'本机 · ')+service.model:'本机参数识别'}</small>
      </div>}
      {scoring&&s&&<form className="scoreSheet sheet" onSubmit={e=>{
        e.preventDefault()
        try{
          const root=graphRoot(p,s.id)
          session.propose({...p,soundtrack:score});force();select(root);compare(false);tell('')
          scorePanel(false);start()
        }catch(err){msg(err)}
      }}>
        <div className="row split"><h2>给这段配声音</h2><button type="button" className="icon" aria-label="关闭声音" onClick={()=>scorePanel(false)}><X/></button></div>
        {(['sfx','music','mix'] as const).map(k=><label key={k}>
          <span className="row">{k==='sfx'?'技能声音':k==='music'?'背景音乐':'音量和留白'}
            {k!=='mix'&&<input aria-label={k==='sfx'?'启用音效':'启用配乐'} type="checkbox" checked={k==='sfx'?score.sfxOn:score.musicOn}
              onChange={e=>arrangeTrack({...score,[k==='sfx'?'sfxOn':'musicOn']:e.target.checked})}/>}</span>
          <textarea rows={2} aria-label={k==='sfx'?'声音描述':k==='music'?'配乐描述':'混音描述'} maxLength={480} value={score[k]} onChange={e=>arrangeTrack({...score,[k]:e.target.value})}/>
        </label>)}
        <div className="row split"><small>按实际出手和接触时间合成</small><button className="primary" type="submit"><Play/>试听整段</button></div>
      </form>}
    </header>
    {inspecting&&referenceFile&&<Reference file={referenceFile} pins={pins} fps={p.fps} close={picked=>{if(picked)pin(picked);inspect(false)}}/>}
    {percent>=0&&<div className="recording"><div className="sheet"><Film/>正在录制 · {percent}% <button onClick={()=>recorder.current?.abort()}>取消录像</button></div></div>}
    <section className="stage">
      <canvas ref={canvas} aria-label="三维试验场"/>
      <Sketch enabled={drawing&&assembling&&board} onStroke={stroke=>ink(a=>[...a.slice(-15),stroke])} strokes={strokes} reset={inkVersion}/>
      {!loaded&&<div className="loading">正在准备角色…</div>}
      <div className="viewBar">
        <div className="tools">{(Object.keys(modes) as Camera[]).map(m=><button key={m} aria-pressed={camera===m} onClick={()=>{changeCamera(m);view.current?.reset()}}>{modes[m]}</button>)}</div>
        <div className="tools">
          {assembling&&board&&<button aria-pressed={drawing} onClick={()=>{if(drawing)clearInk();else{pause();drawOn(true)}}}>{drawing?'退出画笔':'画一画'}</button>}
          {drawing&&strokes.length>0&&<button onClick={()=>ink(a=>a.slice(0,-1))}>撤一笔</button>}
          <button className="icon" aria-label="显示特效" title="特效开关" aria-pressed={fx} onClick={()=>effects(!fx)}>{fx?<Eye/>:<EyeOff/>}</button>
          <button className="icon" aria-label="复位机位" title="复位机位" onClick={()=>view.current?.reset()}><RotateCcw/></button>
          <button className="icon" aria-label="专注画面" title="专注画面" onClick={()=>maximise(!full)}>{full?<Minimize2/>:<Maximize2/>}</button>
        </div>
      </div>
      {!full&&!building&&showLibrary&&<div className="library">
        {p.skills.map((q,i)=><button key={q.id} className="skillTile" aria-pressed={s===q} onClick={()=>choose(q)} title={q.name}>
          <span style={{'--tone':q.color} as React.CSSProperties}>{q.shape==='ring'?<Orbit/>:q.shape==='wing'?<Sparkles/>:q.shape==='orb'?<Aperture/>:<Box/>}</span>
          <strong>{q.name}</strong><small>{String(i+1).padStart(2,'0')}</small>
        </button>)}
        <button className="add" onClick={()=>{write('');create()}}><Plus/>手工新建</button>
      </div>}
      {s&&!full&&!building&&<nav aria-label="精修技能">
        {parts.map(part=>{const Icon=partIcon[part];return <button key={part} aria-pressed={panel===part} onClick={()=>show(panel===part?null:part)}><Icon/>{part==='stage'?'视听':part==='status'?'状态':groups[part].slice(-2)}</button>})}
      </nav>}
      {!building&&!full&&panel&&(s||panel==='actors')&&<aside className="sheet">
        <div className="row split"><span className="sub">{panel==='actors'?'演员与场地':s?.name}</span>
          <button className="icon" aria-label="收起面板" onClick={()=>show(null)}><X/></button></div>
        {panel==='actors'?<CastPanel p={p} id={actorId} pick={actor} propose={propose}/>:s&&
          <Inspector key={s.id+panel} s={s} p={p} part={panel} edit={edit} propose={propose} draw={draw}
            cameraTools={<>
              <small>暂停后在全身、俯视、近景或反面调整角度，记录机位。在「演出」中回看。记录后会优先使用这些机位。</small>
              <button disabled={playing||camera==='film'} onClick={()=>{
                const key=view.current?.captureCamera(currentFrame/p.fps)
                if(!key)return
                const others=(s.cameraKeys??[]).filter(x=>Math.round(x.at*p.fps)!==currentFrame)
                if(others.length>=64){tell('一招最多记录 64 个机位');return}
                edit({cameraKeys:[...others,key].sort((a,b)=>a.at-b.at)})
              }}>记录机位 · {currentFrame} 帧</button>
              {s.cameraKeys?.map((key,i)=><div className="row split" key={key.at}>
                <button onClick={()=>{changeCamera('film');seek(key.at)}}>机位 {i+1} · {Math.round(key.at*p.fps)} 帧</button>
                <button className="icon" aria-label={'移除机位 '+(i+1)} onClick={()=>edit({cameraKeys:s.cameraKeys?.filter(k=>k!==key)})}><Trash2/></button>
              </div>)}
            </>}
            toggleDraw={()=>{if(!draw){edit({path:'arc'});seek(s.release+.3)}pen(!draw)}}/>}
        {s&&panel!=='actors'&&<div className="row footer"><button onClick={()=>create({...s,id:crypto.randomUUID(),name:s.name.slice(0,35)+' · 副本'})}><Copy/>复制技能</button>
          <button aria-label="删除技能" className="icon" onClick={()=>{try{propose(p.graph?removeNode(p,s.id):{...p,skills:p.skills.filter(k=>k!==s),previewEntry:p.previewEntry===s.id?undefined:p.previewEntry,slots:p.slots?.filter(l=>l.entry!==s.id),ink:p.ink?.filter(i=>i.skillId!==s.id),locks:p.locks.filter(l=>l.id!==s.id)});show(null);seek(0)}catch(e){msg(e)}}}><Trash2/></button></div>}
      </aside>}
      <div className={'bottom '+(panel&&!full?'shift':'')}>
        {chain&&!full&&!building&&<div className="status">{chain}</div>}
        {!building&&!full&&<div className="hint">{draw?'在画面中上下或左右拖动弧线':panel==='actors'?'拖动角色调整站位 · 单击选择角色':s?.target==='ground'?'单击地面调整落点':'拖动角色换位 · 右键环绕 · 滚轮缩放'}</div>}
        {!!active&&<div className="status">{active}</div>}
        {message&&<div role="alert">{message}<button className="icon" aria-label="关闭提示" onClick={()=>tell('')}><X/></button></div>}
        {session.pending&&!full&&!building&&<div className="preview">
          <div className="grow"><strong>{old?'查看原版':'预览中'}</strong><small>{delta.length?delta.slice(0,4).map(k=>fields[k].label).join('、')+(delta.length>4?'…':''):!before&&s?'新技能':'场景或工程修改'}</small></div>
          <button aria-pressed={old} onClick={()=>compare(!old)}><Columns2/>{old?'回到预览':'对比原版'}</button>
          <button onClick={discard}>放弃</button><button className="primary" onClick={accept}><Check/>采用</button>
        </div>}
        {(!building||!s&&!board)&&!full&&<div className="promptGroup">
          {!s&&!building&&<div className="inspire">{[...samples,'先横扫放出两枚金色棱晶，追踪对手并定身两秒，命中后自动生成一圈紫色星环环绕自己并加速'].map((sample,i)=><button key={sample} disabled={busy} onClick={()=>{write(sample);void generate(sample,true)}}><Sparkles/>{['冰蝶追踪','跃起星环','环身灵珠','两招联动'][i]}</button>)}</div>}
          {candidate&&candidate.id===s?.id&&<div className="recommend"><span>AI 建议 · {changes(s,{...s,...candidate.values}).map(k=>fields[k].label).slice(0,4).join('、')}</span>
            <button onClick={useSuggestion}>预览建议</button><button className="icon" aria-label="忽略建议" onClick={()=>setCandidate(null)}><X/></button></div>}
          <div className="prompt">
            <input type="file" hidden ref={media} accept="image/*,video/*" onChange={async e=>{
              const f=e.target.files?.[0];e.target.value='';if(f)try{ref(await reference(f));sourceFile(f);pin({});tell('')}catch(x){msg(x)}
            }}/>
            <button className="icon" title="添加参考图或视频" aria-label="添加参考图或视频" onClick={()=>media.current?.click()}><ImagePlus/></button>
            {images.length>0&&<><button className="thumb" aria-label="移除参考" disabled={busy} onClick={clearReference}><img src={images[0]}/><X/></button>
              <button aria-label="指定参考细节" aria-pressed={!!Object.keys(pins).length} disabled={busy} onClick={()=>inspect(true)}>{Object.keys(pins).length?'已指定 '+Object.keys(pins).length+' 项':'取色与定时'}</button></>}
            <textarea rows={1} value={text} maxLength={1200} onChange={e=>write(e.target.value)}
              onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void generate()}}}
              placeholder={s?'继续描述修改，例如「只把拖尾延长半秒」':building?'也可以说一句，让 AI 帮你拼。例如「腾空放出三枚冰蝶」':'描述你的技能，或从上方灵感开始…'} aria-label="技能描述"/>
            {busy?<button aria-label="停止生成" onClick={()=>abort.current?.abort()}>停止</button>:<button className="primary" onClick={()=>generate()}><Wand2/>{s?'修改':'生成'}</button>}
          </div>
          <div className="under">
            {panel&&panel!=='actors'&&s&&<label><input type="checkbox" checked={scope} onChange={e=>limit(e.target.checked)}/>只改{groups[panel]}</label>}
            <small>{busy?'正在细化 · 可先试放':service.remote?'云端处理输入及参考':images.length&&!service.vision?'本机取样 · 请先指定参考细节':notice||'本机创作'}</small>
            {s&&<button className="quiet" disabled={busy} onClick={()=>generate(text,true)}><Plus/>另生成一招</button>}
          </div>
        </div>}
      </div>
    </section>
    {assembling&&board&&<Blueprint session={session} s={s} playing={playing} t={t} span={span} chain={chain} old={old} compare={compare}
      drawing={drawing} hasInk={!!strokes.length} clearInk={clearInk} drawInput={text=>drawChange(p,s?.id,strokes,text,view.current!.sketchContext())}
      hitCount={view.current?.sequence?.casts.find(c=>c.behavior?.kind==='launch')?.targets?.length}
      sequence={measured?view.current?.sequence:undefined}
      change={blockPreview} pause={pause} play={id=>{select(id);start()}} seek={seek} accept={accept} cancel={discard}
      refine={()=>switchMode(false,'action')} fail={msg} generate={generate} busy={busy} stop={()=>abort.current?.abort()} notice={notice}/>}
    {assembling&&!board&&<BlockDesk session={session} s={s} pending={session.pending} old={old} compare={compare}
      playing={playing} time={t} span={span} pause={pause} resume={()=>start(t>=span?0:t)} seek={seek}
      play={id=>{select(id);start()}} change={blockPreview} fail={msg} accept={accept} cancel={discard}
      notice={busy?'正在细化，随时可以改':candidate?'精修里有新的 AI 建议':notice} refine={part=>switchMode(false,part)}/>}
    {s&&!assembling&&<footer>
      <div className="transport">
        <button className="primary" onClick={()=>start()}><RefreshCw/>试放</button>
        <button className="icon" aria-label={playing?'暂停':'播放'} onClick={()=>playing?pause():start(t>=span?0:t)}>{playing?<Pause/>:<Play/>}</button>
        <button className="icon fine" aria-label="上一帧" onClick={()=>seek(t-1/p.fps)}><ChevronLeft/></button>
        <button className="icon fine" aria-label="下一帧" onClick={()=>seek(t+1/p.fps)}><ChevronRight/></button>
        <select aria-label="播放速度" value={speed} onChange={e=>rate(+e.target.value)}>{[.25,.5,1,1.5].map(v=><option key={v} value={v}>{v}×</option>)}</select>
        <button className="icon" title="循环" aria-label="循环" aria-pressed={loop} onClick={()=>repeat(!loop)}><RefreshCw/></button>
        <span className="time">{currentFrame} / {timelineEnd} 帧</span>
        <span className="grow"/><small>{frame.contacts.filter(c=>c.target!==-1).length} 次接触</small>
        <small>{(currentFrame/p.fps).toFixed(2)} 秒</small>
      </div>
      <div className="timeline">
        <input type="range" aria-label="作品帧" min={0} max={timelineEnd} value={currentFrame} onChange={e=>seek(+e.target.value/p.fps)}/>
        <div className="phases">{([0,s.release,measured?.last||timeline(s,p.actors,p.aim).last,span] as number[]).map((x,i)=>
          <button key={i} onClick={()=>seek(Math.ceil(x*p.fps-1e-6)/p.fps)}>{i===2&&measured?.last?'末次接触':Object.values(labels)[i]} <span>{Math.ceil(x*p.fps-1e-6)}f</span></button>)}</div>
      </div>
    </footer>}
  </main>
}
const mount=createRoot(document.getElementById('app')!)
Promise.all([createRuntime(),hostId?hostConnection():undefined]).then(async([runtime,host])=>{
  if(host?.ready)throw Error('工程已回传。请在宿主中重新打开。')
  const source=await prepare(host?projectSchema.parse(host.project):inDirector?emptyProject():await recent())
  mount.render(<Workbench runtime={runtime} source={source}/>)
}).catch(e=>mount.render(<div role="alert">{String(e)}</div>))
