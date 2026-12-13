import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, Box, Boxes, Check, ChevronDown, CircleStop, Compass, CornerUpRight, Crosshair, Diamond, Download, Ellipsis, FolderOpen, Footprints, Layers2,
  DoorOpen, LocateFixed, Map as MapView, MapPinned, Minus, Mountain, Move, Image as SceneImage, PencilRuler, Play, Plus, RotateCw, Route, Scan, Shuffle, X, type LucideIcon } from 'lucide-react'
import { blank, bounds, compile, dist, horizontal, makeId, mid, Session, walker, xz, type Op, type Rejection, type XZ } from '../../sdk/index.js'
import { clean, download, json, openProject, saveProject, type Project } from '../files.js'
import { PlayScene } from './Scene.js'
import { PlayMap } from './Map.js'
import type { EditRequest } from './worker.js'
import { restoreProbe, twoPoints, type Options, type Pins, type Result, type ViewMode } from './probe.js'
import './style.css'
import './player.css'

const tip:Record<Rejection['reason'],string>={
  obstacle:'有物件挡路',overhead:'上方太低，请检查净高',boundary:'靠边太近，请把落点往内挪',
  drop:'落差太大，试着加台阶',step:'台阶太高，试着延长坡道',slope:'坡太陡，试着延长坡道',
  water:'水太深，请换浅滩或补桥',narrow:'支撑不足，请加宽路面',region:'经过禁区，请调整路线',
  unsupported:'路面低于地形，请检查高度',jump:'超出跨越范围',
}
const value=(n:number)=>String(Number(n.toFixed(2)))
const metres=(n?:number|null)=>n==null?'—':value(n)+' m'
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e)
const questions=[['pass','能过去吗',Route],['rear','能绕背吗',Shuffle],['share','两边差多少',Diamond]] as const
const defaults:Options={radius:walker.radius,spacing:1,margin:8,maxRelative:.1}
const newProject=()=>({session:new Session(blank('未命名地图')),media:new Map()})
const worker=()=>new Worker(new URL('./play-worker.js',import.meta.url),{type:'module'})

function Tool({name,icon:Icon,click,pressed,disabled,primary,expanded}:{name:string,icon:LucideIcon,click:()=>void,pressed?:boolean,disabled?:boolean,primary?:boolean,expanded?:boolean}){
  return <button className={'pl-icon'+(primary?' pl-primary':'')} title={name} aria-label={name} disabled={disabled}
    aria-pressed={pressed} aria-expanded={expanded} onClick={click}><Icon aria-hidden="true"/></button>
}

/** Standalone host. Project swaps open previously saved data as a new session.
 * A map edit always stages ops against the current revision, including a repair. */
export function PlayWorkbench({exampleUrl,initialExample=false}:{exampleUrl?:string,initialExample?:boolean}={}){
  const [project,install]=useState(newProject)
  const {session,media}=project
  const [incoming,open]=useState<Project>()
  const [stamp,refresh]=useState(0)
  const [compare,toggle]=useState(false)
  const [busy,wait]=useState(false)
  const [error,warn]=useState('')
  const [points,select]=useState<Pins>([])
  const [mode,question]=useState<ViewMode>('pass')
  const [tool,choose]=useState<'point'|'block'|'target'|'street'|'hill'>('point')
  const [size,setSize]=useState<XZ>([3,6])
  const [options,configure]=useState(defaults)
  const [span,zoom]=useState(40)
  const [center,focus]=useState<XZ>([0,0])
  const [flip,turn]=useState(false)
  const [playing,play]=useState(false)
  const [view,setView]=useState<'scene'|'collision'|'plan'>(()=>new URLSearchParams(location.search).get('view')==='plan'?'plan':'scene')
  const [advanced,details]=useState(false)
  const [editing,editTools]=useState(false)
  const [travel,setTravel]=useState<'idle'|'walking'|'blocked'|'arrived'>('idle')
  const [run,setRun]=useState<{id:number,kind:'direct'|'route'}|null>(null)
  const nextRun=useRef(0)
  const auto=useRef(false)
  const samplePins=useRef<Pins|undefined>(undefined)
  const openedExample=useRef(false)
  const stop=useCallback(()=>play(false),[])
  const [reply,answer]=useState<{request:unknown,result?:Result,error?:string}>()
  const file=useRef<HTMLInputElement>(null)
  const checks=useRef<HTMLInputElement>(null)
  const preview=session.preview
  const pending=!!preview||!!incoming
  const world=(!compare&&(preview?.world??incoming?.world))||session.world
  const site=useMemo(()=>compile(world),[world])
  const [a,b,c]=points
  const plan=view==='plan'
  const pins=useMemo<Pins>(()=>incoming?[]:mode==='share'&&a&&b&&!c?[a,b,mid(a,b)]:points,[incoming,points,mode])
  const request=useMemo(()=>({world,pins,options}),[world,pins,options,stamp])
  const active=reply?.request===request?reply:undefined
  const result=active?.result
  const measuring=!!pins[1]&&!active
  const routes=result?.report.routes
  const row=routes?.[0]
  const share=result?.report.resources[0]?.rows[0]
  const visible=mode==='share'?routes?.slice(2):routes?.slice(0,1)
  const affected=visible?.find(r=>r.directFailure)
  const obstacle=affected?.directFailure
  const blocker=obstacle?.blocker
  const obj=blocker?site.byId.get(blocker):undefined
  const journey=mode==='share'?routes?.[2]?.journey:mode==='rear'?row?.flank:row?.journey
  const walk=mode==='share'?routes?.[2]?.walk:mode==='rear'?row?.flankWalk:row?.walk
  const failedWalk=walk?.maxError!==undefined&&walk.maxError>options.radius
  const state=compare?'原版':preview?'修改预览':incoming?'打开预览':'已确认'
  const changed=preview?.diff.modified[0]
  const old=changed?session.world.nodes.find(n=>n.id===changed):undefined
  const moved=old&&preview?.world.nodes.find(n=>n.id===changed&&dist(horizontal(n.position),horizontal(old.position))>0)
  const original=useMemo(()=>moved&&!compare?compile(session.world).obstacles.find(o=>o.id===moved.id):undefined,[moved,compare,session])
  const hint=busy?'正在处理…':pending?'检查改动后再决定是否保留':tool==='block'?'点击要摆放的中心位置':
    tool==='target'?'点击地图，放置公共资源点 C':!a?'先在地图上点起点 A':!b?'再点终点 B':'点地图可重新选起点'
  function clearTravel(){
    setRun(null);setTravel('idle');auto.current=false
  }
  function startTravel(kind:'direct'|'route'){
    if(kind==='route'&&options.alongRoads&&journey?.points.length){
      const area=bounds(journey.points.map(horizontal))
      focus(area.center)
      zoom(Math.max(10,Math.hypot(area.width,area.depth)*1.68))
      details(false)
    }
    setTravel('walking')
    setRun({id:++nextRun.current,kind})
  }
  function frameWalk(from:XZ,to:XZ){
    focus(mid(from,to))
    zoom(Math.max(10,dist(from,to)*1.4))
  }
  useEffect(()=>{
    if(!result||plan||!auto.current||pending)return
    auto.current=false
    if(mode==='pass'||journey)startTravel(mode==='pass'?'direct':'route')
  },[result,plan,pending,mode,journey])
  function switchView(next:typeof view){
    if(next===view)return
    if(next==='plan'&&(tool==='street'||tool==='hill'))choose('point')
    if(next==='plan'||plan){stop();clearTravel()}
    setView(next);details(false);editTools(false)
  }
  function switchQuestion(next:ViewMode){
    clearTravel();question(next);stop();choose('point')
  }
  useEffect(()=>{
    stop()
    if(!request.pins[1])return
    try{
      const rules=twoPoints(request.world,request.pins,request.options)
      const task=worker()
      task.onmessage=({data})=>{answer({request,result:data.report?{rules,report:data.report}:undefined,error:data.error});task.terminate()}
      task.onerror=()=>{answer({request,error:'测量模块加载失败。'});task.terminate()}
      task.postMessage({world:request.world,rules})
      return ()=>task.terminate()
    }catch(e){answer({request,error:errorText(e)})}
  },[request,stop])
  function reset(){
    refresh(n=>n+1);toggle(false);warn('');choose('point');stop();clearTravel()
  }
  function propose(ops:Op[],label:string,revision=session.revision){
    if(session.preview||incoming)return
    try{session.propose(ops,label,revision);reset()}catch(e){warn(errorText(e))}
  }
  function pick(raw:XZ){
    if(busy||pending)return
    stop();warn('');clearTravel()
    const p=plan&&!options.alongRoads?raw.map(v=>Math.round(v/options.spacing)*options.spacing) as XZ:raw
    if(Math.max(...p.map(Math.abs))>world.terrain.span/2)return warn('吸附点超过地图边界。')
    if(tool==='hill'){
      requestEdit({hill:p},'抬起缓坡','请在离道路和房屋远一点的空地上试试。')
    }else if(tool==='block'){
      if(!size.every(n=>n>0&&n<=world.terrain.span))return warn('请检查障碍物的宽和深。')
      if(p.some((n,i)=>Math.abs(n)+size[i]/2>world.terrain.span/2))return warn('请往里放一些，让物件留在地图内。')
      const y=site.ground.height(p)
      propose([{op:'insert',node:{id:makeId('block'),name:'方块 '+(world.nodes.length+1),
        position:[p[0],site.ground.floor(p,y,walker.step)-y,p[1]],body:{kind:'shape',width:size[0],depth:size[1],height:2}}}],'放置障碍物')
    }else if(tool==='target'){
      if(a&&b&&(dist(p,a)<.001||dist(p,b)<.001))return warn('资源点要与两个入口分开。')
      select([a,b,p]);choose('point')
    }else if(!a||b)select([p])
    else if(dist(p,a)>.001){select([a,p]);auto.current=!plan}
    else warn('两个点太近，请换个位置。')
  }
  function requestEdit(input:EditRequest,label:string,empty:string){
    if(pending||busy)return
    const task=worker(),base=session.revision
    wait(true);warn('');stop()
    task.onerror=()=>{task.terminate();wait(false);warn('无法计算这次改动。')}
    task.onmessage=({data})=>{
      task.terminate();wait(false)
      if(!data.ops?.length)return warn(data.error||empty)
      propose(data.ops,label,base)
    }
    task.postMessage({world:session.world,...input})
  }
  function fix(){
    if(!result||!affected||!blocker||!obj)return
    requestEdit({rules:result.rules,fix:{route:affected.id,blocker}},'移开「'+obj.name+'」','两侧都没有安全落点，或物件有关联。请手动检查周边。')
  }
  function connect(id:string){
    const building=site.byId.get(id)
    if(!building||pending||busy)return
    if(building.locked)return warn('房屋已锁定。')
    if(site.ground.decks.some(r=>r.route.door?.building===id))return warn('门口已有连接道路。')
    requestEdit({building:id},'接通 · '+building.name,'没有合适的新路。请检查门口朝向、空地和附近的街道。')
  }
  async function read(f:File){
    if(busy||pending)return
    wait(true);warn('');stop()
    try{
      const next=await openProject(f)
      compile(next.world)
      clearTravel();open(next);toggle(false)
    }catch(e){warn(errorText(e))}finally{wait(false)}
  }
  async function save(){
    if(busy||pending||session.preview)return
    wait(true)
    try{download(await saveProject(session.world,media),clean(session.world.title)+'.zaojing')}
    catch(e){warn(errorText(e))}finally{wait(false)}
  }
  async function restore(f:File){
    if(lock)return
    wait(true);stop();warn('')
    try{
      const saved=restoreProbe(session.world,JSON.parse(await f.text()))
      clearTravel();select(saved.pins);configure(saved.options);choose('point')
    }catch(e){warn(errorText(e))}finally{wait(false)}
  }
  async function example(){
    if(!exampleUrl||lock||session.world.nodes.length)return
    wait(true);warn('');clearTravel()
    try{
      const response=await fetch(exampleUrl)
      if(!response.ok)throw Error('街景示例加载失败。')
      const content=await response.json()
      const start=xz.parse(content.pins?.[0]),end=xz.parse(content.pins?.[1])
      session.propose(content.ops,'体验街景',session.revision)
      samplePins.current=[start,end]
      frameWalk(start,end)
      select([start,end]);toggle(false);refresh(n=>n+1)
    }catch(e){warn(errorText(e))}finally{wait(false)}
  }
  useEffect(()=>{
    if(initialExample&&exampleUrl&&!openedExample.current){
      openedExample.current=true
      void example()
    }
  },[initialExample,exampleUrl])
  function finish(accept:boolean){
    try{
      if(preview)accept?session.approve(preview.id):session.discard(preview.id)
      if(incoming){
        if(accept){
          install({session:new Session(incoming.world),media:incoming.media})
          select([]);turn(false);focus([0,0]);question('pass');configure(defaults)
          zoom(incoming.world.terrain.span)
        }
        open(undefined)
      }
      reset()
      if(samplePins.current){
        if(accept)auto.current=!plan
        else{select([]);focus([0,0]);zoom(40)}
        samplePins.current=undefined
      }
    }catch(e){warn(errorText(e))}
  }
  const lock=busy||pending
  const roads=!!options.alongRoads
  const routeName=roads?'沿街':'方格'
  const label=mode==='share'?share?.relative==null?share?.left==null&&share?.right==null?'双方都到不了':'有一侧到不了':share.ok?'双方成本接近':'双方差距偏大':
    mode==='rear'?journey?'可以从背侧接近':'未找到背侧通路':
    !journey?(row?.directLength!=null?'直线可通，'+routeName+'路线未接通':'未找到通路'):obstacle?'直路受阻，能绕行':'可以通过'
  const canMove=!!obj&&obstacle?.reason==='obstacle'&&!obj.locked&&!obj.anchor&&!obj.rest&&obj.sample===undefined&&
    (obj.body.kind==='prop'||obj.body.kind==='shape'&&['box','cylinder'].includes(obj.body.shape))
  const walking=travel==='walking'
  const activeName=obj?.name
  const travelMessage=travel==='arrived'?'走到了':travel==='blocked'?(activeName?activeName+'挡住了去路':'走到这里停住了'):
    walking?(run?.kind==='route'?'正在沿路线走':'正在往目的地走'):''
  const message=travelMessage||(mode==='share'&&share?(share.left===null||share.right===null?'有人到不了这里':
    share.ok?'两边走过来差不多远':(share.left>share.right?'左边':'右边')+'要多走一段路'):
    mode==='rear'&&row?(row.flank?'可以从背后走到':'背后这条路走不通'):
    row?obstacle?(activeName?activeName+'挡在路上':tip[obstacle.reason]):'前面可以直接走':
    measuring?'在看怎么走…':a?'点地面，选目的地':'点地面，放下人物')
  const simpleHint=tool==='street'?'点房屋，把门口接到街上':tool==='hill'?'点空地，抬起缓坡':
    tool==='block'?'点地面摆放方块':tool==='target'?'点地面标记两边要去的地方':null
  const fallback=useCallback(()=>{setView('plan');choose('point');setTravel('idle');setRun(null)},[])
  function framePoints(){
    if(!a||!b)return
    if(!plan)return frameWalk(a,b)
    focus(mid(a,b));zoom(Math.max(10,dist(a,b)*1.65))
  }
  function overlook(){
    const houses=site.objects.filter(n=>n.visible&&n.body.kind==='building').map(n=>horizontal(n.position))
    const extent=houses.length>1?bounds(houses):undefined
    focus(extent?.center??[0,0])
    zoom(extent?Math.max(26,Math.hypot(extent.width,extent.depth)*1.86):world.terrain.span)
    details(false);editTools(false)
  }
  return <main className={'pl'+(plan?'':' pl-player'+(advanced?' pl-advanced':''))}>
    <header>
      {plan?<>
      <div className="pl-brand"><MapPinned size={23}/>造境 <span>去现场走走</span></div>
      <span className="pl-title">{world.title}　·　{world.nodes.length} 件</span>
      <span className={'pl-badge '+(pending?'pl-warm':'')}>{state}</span>
      <div className="pl-views" role="group" aria-label="查看方式">
        {([['scene','场景'],['collision','碰撞'],['plan','俯视图']] as const).map(([id,name])=>
          <button key={id} aria-pressed={view===id} onClick={()=>switchView(id)}>{name}</button>)}
      </div>
      <button disabled={lock} onClick={()=>file.current?.click()}><FolderOpen/>打开工程</button>
      <button disabled={lock} className="pl-green" onClick={save}><Download/>保存工程</button>
      </>:<>
        <div className="pl-project"><Tool name="俯瞰街区" icon={Compass} click={overlook}/><span>{world.title}</span>
          <Tool name="打开工程" icon={FolderOpen} disabled={lock} click={()=>file.current?.click()}/>
          <Tool name="保存工程" icon={Download} disabled={lock} click={save}/>
        </div>
        <div className="pl-view-switch" role="group" aria-label="查看方式">
          {([['scene','场景',SceneImage],['collision','碰撞',Box],['plan','俯视图',MapView]] as const).map(([id,name,Icon])=>
            <Tool key={id} name={name} icon={Icon} pressed={view===id} click={()=>switchView(id)}/>)}
        </div>
      </>}
      <input type="file" hidden ref={file} accept=".zaojing,.json" onChange={e=>{
        const f=e.target.files?.[0];if(f)read(f);e.target.value=''
      }}/>
    </header>
    <section className="pl-stage">
      {plan?<div className="pl-tools">
        <button className={tool==='point'?'pl-on':''} disabled={lock} onClick={()=>choose('point')}><Crosshair/>{plan?'选两点':'点地面试走'}</button>
        <button className={tool==='block'?'pl-on':''} disabled={lock} onClick={()=>choose('block')}><Box/>放障碍物</button>
        <button className={tool==='target'?'pl-on':''} disabled={lock||!b} onClick={()=>{switchQuestion('share');choose('target')}}><Diamond/>放资源点</button>
        <div className="pl-space"/>
        <button title="交换起终点" disabled={lock||!b} onClick={()=>{clearTravel();select([b,a,c])}}><ArrowLeftRight/></button>
        <button title="反向查看" onClick={()=>turn(!flip)}><RotateCw/></button>
        <button title="放大" onClick={()=>zoom(Math.max(6,span/2))}><Plus/></button>
        <button title="缩小" onClick={()=>zoom(Math.min(world.terrain.span,span*2))}><Minus/></button>
        <button title="聚焦两点" disabled={!a||!b} onClick={framePoints}><LocateFixed/></button>
      </div>:<div className="pl-edit-tools">
        <Tool name="地图工具" icon={PencilRuler} pressed={editing} expanded={editing} click={()=>{editTools(!editing);warn('')}}/>
        {editing&&<div className="pl-tool-picker" role="group" aria-label="地图工具">
          <Tool name="点地面试走" icon={Footprints} pressed={tool==='point'} disabled={lock} click={()=>{choose('point');editTools(false)}}/>
          <Tool name="放障碍物" icon={Boxes} pressed={tool==='block'} disabled={lock} click={()=>{choose('block');editTools(false)}}/>
          <Tool name="连接街道" icon={DoorOpen} pressed={tool==='street'} disabled={lock} click={()=>{choose('street');editTools(false)}}/>
          <Tool name="抬起缓坡" icon={Mountain} pressed={tool==='hill'} disabled={lock} click={()=>{choose('hill');editTools(false)}}/>
          <Tool name="放资源点" icon={Diamond} pressed={tool==='target'} disabled={lock||!b}
            click={()=>{switchQuestion('share');choose('target');editTools(false)}}/>
          <Tool name="交换起终点" icon={ArrowLeftRight} disabled={lock||!b} click={()=>{clearTravel();select([b,a,c]);editTools(false)}}/>
          <Tool name="反向查看" icon={RotateCw} click={()=>turn(!flip)}/>
        </div>}
      </div>}
      <div className="pl-paper">
        {plan?<><PlayMap {...{site,pins,mode,result,span,center,flip,playing,stop,original}} highlight={blocker}
          disabled={lock} onPick={pick}/>
        <div className="pl-guide">{hint}</div>
        <span className="pl-north">{flip?'↓':'↑'} −Z</span>
        <span className="pl-key">{roads?'沿街道和小路找路':'格距 '+options.spacing+' m　·　虚框内找路'}</span></>:
        <>
          <PlayScene {...{site,pins,mode,result,span,center,flip,original,run}} media={!compare&&incoming?incoming.media:media}
            onBuilding={tool==='street'?connect:undefined}
            collision={view==='collision'} highlight={blocker} disabled={lock} onPick={pick} onTravel={setTravel} onFallback={fallback}/>
          <div className="pl-trip" data-travel={travel}>
            <span className="pl-trip-text pl-sr" role="status" aria-live="polite">{simpleHint||message}</span>
            {(error||active?.error)&&<p className="pl-instruction" role="alert">{error||active?.error}</p>}
            {!pending&&!error&&(simpleHint||!b)&&<p className="pl-instruction">{simpleHint||message}</p>}
            <div className="pl-trip-actions">
              {!a&&!lock&&!world.nodes.length&&exampleUrl&&<button className="pl-start" onClick={example}><Play/>体验街景</button>}
              {row&&mode==='pass'&&<Tool name="直走一次" icon={Play} primary={travel!=='blocked'} click={()=>startTravel('direct')} disabled={busy}/>}
              {row&&journey&&(obstacle||mode!=='pass'||roads)&&<Tool name={mode==='pass'?(roads?'沿街走':'绕过去'):mode==='rear'?'从背后走':'从第一处出发'}
                icon={roads?Route:CornerUpRight} primary={travel==='blocked'} disabled={busy} click={()=>startTravel('route')}/>}
              {canMove&&!pending&&<Tool name={'预览移开「'+activeName+'」'} icon={Move} disabled={busy} click={fix}/>}
              {a&&b&&<span className="pl-hairline"/>}
              {obstacle&&<Tool name="看挡路处" icon={Scan} click={()=>{focus(horizontal(obstacle.at));zoom(Math.max(5,options.radius*16))}}/>}
              {a&&b&&<Tool name="聚焦两点" icon={LocateFixed} click={framePoints}/>}
              <Tool name={advanced?'收起详情':'测量详情'} icon={Ellipsis} expanded={advanced} pressed={advanced} click={()=>details(!advanced)}/>
            </div>
          </div>
        </>}
      </div>
    </section>
    <aside>
      <div className="pl-scroll">
        <div className="pl-tabs">{questions.map(([key,text,Icon])=>
          <button key={key} className={mode===key?'pl-on':''} disabled={busy} onClick={()=>switchQuestion(key)}>
            <Icon/>{text}</button>)}</div>
        <label>只沿街道和小路找路<input type="checkbox" checked={roads} disabled={busy}
          onChange={e=>{stop();clearTravel();configure({...options,alongRoads:e.target.checked})}}/></label>
        <div className="pl-pins">{['A','B',...(mode==='share'?['C']:[])].map((key,i)=>
          <div key={key}><b>{key}</b> {pins[i]?pins[i]!.map(value).join(' , '):'未选'}</div>)}</div>
        {tool==='block'&&<div className="pl-card"><strong>石质方块 · 高 2 m</strong>
          {size.map((n,i)=><label key={i}>{i?'深':'宽'}（米）<input type="number" value={n} min={.1} step={.5}
            onChange={e=>setSize(i?[size[0],+e.target.value]:[+e.target.value,size[1]])}/></label>)}</div>}
        {(error||active?.error)&&<p role="alert">{error||active?.error}</p>}
        {measuring?<p role="status">正在量路、核对步行…</p>:!row?<div className="pl-empty">
          <Route size={38}/><h2>{incoming?'检查待打开的工程':a?'选一个目的地':'从哪里出发？'}</h2>
          <p>{incoming?'打开后会切换工程。请先保存需要保留的工作。':'点选地图上的两个位置，查看去程、返程和哪段路需要绕开。也可以摆个方块试试。'}</p>
        </div>:<>
          <div role="status" className="pl-summary">
            <h2>{label}</h2>
            {mode==='share'?<>
              <div className="pl-metrics"><div>从 A 出发<b>{share?.left==null?'不通':value(share.left)}</b></div>
                <div>从 B 出发<b>{share?.right==null?'不通':value(share.right)}</b></div>
                <div>相对差<b>{share?.relative==null?'—':value(share.relative*100)+'%'}</b></div></div>
              <p>{c?'按选定的 C 点测量。':'默认将两点中间作为 C。可点「放资源点」换位置。'}成本为加权里程，差值除以双方平均成本。容许 {value(options.maxRelative*100)}%。</p>
            </>:<>
              <div className="pl-metrics">
                <div>{mode==='pass'?routeName+'路线':'背侧路线'}<b>{metres(journey?.length)}</b></div>
                <div>中心最窄<b>{metres(journey?.minWidth)}</b></div>
                <div>绕行倍数<b>{journey?.detour==null?'—':value(journey.detour)+'×'}</b></div>
              </div>
              {mode==='rear'?<p>B 面向 A。距 B {metres(result?.rules.routes[0].rear?.radius)} 内只走背后绿色扇区（左右各 60°）。{row.extraCost!=null?'额外成本 '+value(row.extraCost)+'。':''}</p>:
                <p>{routeName}返程 {routes?.[1].journey?metres(routes[1].journey.length):'未找到'}　·　{row.sight?'视线有遮挡':'能看见终点'}{journey&&('　·　'+(journey.minHeadroom==null?'未测到顶面':'净高 '+metres(journey.minHeadroom)))}</p>}
            </>}
            {mode==='pass'&&row.directLength!=null&&<p>直走 {metres(row.directLength)}　·　步行最大偏差 {metres(row.directWalk?.maxError)}</p>}
            {mode!=='share'&&share&&!share.ok&&<p className="pl-note">
              {share.relative==null?'公共资源 C 未能从两边抵达':'到资源 C 的成本相差 '+value(share.relative*100)+'%，超过容许的 '+value(options.maxRelative*100)+'%。'}
            </p>}
            {!journey&&<p>{roads?'请检查路口是否接通，或关闭沿街找路。':'可尝试缩小格距或扩大搜索范围。'}</p>}
          </div>
          {obstacle&&<div className="pl-block">
            <strong>{affected?.from} → {affected?.to} 直线{tip[obstacle.reason]}</strong>
            <p>{obj?.name}　X / Z　{horizontal(obstacle.at).map(value).join(' , ')} m</p>
            {blocker&&<p>影响直线　{result?.report.directImpacts.find(g=>g.blocker===blocker)?.routeIds.map(s=>s.split('').join(' → ')).join('、')}</p>}
            {canMove?<button disabled={lock} onClick={fix}>预览移开「{obj.name}」</button>:
              obstacle.reason==='obstacle'&&<p>{obj?.locked?'物件已锁定。':'请检查物件或墙的位置，预留人物直径。'}</p>}
          </div>}
          {journey&&<div className="pl-walk">
            <p>{mode==='share'?'A → C　':mode==='rear'?'背侧路线 · ':routeName+'路线 · '}步行回放{walk?.maxError===undefined?'不可用':'最大偏差 '+metres(walk.maxError)}{failedWalk?'，已偏离路线':''}</p>
            <button onClick={()=>play(!playing)} disabled={busy||walk?.maxError===undefined}>
              {playing?<CircleStop/>:<Footprints/>}{playing?'停止试走':'沿线试走 · 3 m/s'}</button></div>}
        </>}
        <details><summary>测量设置 <ChevronDown/></summary>
          {([['radius','人物半径（米）'],['spacing','格距与吸附（米）'],['margin','搜索外扩（米）'],['maxRelative','容许差距（%）']] as const)
            .map(([key,title])=>{
              const scale=key==='maxRelative'?100:1
              return <label key={key}>{title}<input type="number" disabled={lock} min={0} step="any"
                value={Number((options[key]*scale).toFixed(4))} onChange={e=>configure({...options,[key]:+e.target.value/scale})}/></label>
            })}
          <p>{roads?'沿道路中心线和实际接通的路口搜索。':'按方格搜索，优先取最高可站表面。'}宽度取沿途采样点的中心对称直径，细小物件可能漏测。视线使用碰撞轮廓。</p>
        </details>
        <input type="file" hidden ref={checks} accept=".json" onChange={e=>{
          const f=e.target.files?.[0];if(f)restore(f);e.target.value=''
        }}/>
        <div className="pl-files">
          {result&&<button className="pl-link" disabled={lock} onClick={()=>download(json({...result,options}),'路线检查.json')}><Download/>下载规则与结果</button>}
          <button className="pl-link" disabled={lock} onClick={()=>checks.current?.click()}><FolderOpen/>载入规则复测</button>
        </div>
      </div>
      {pending&&<footer>
        <strong>{incoming?'打开「'+incoming.world.title+'」':preview?.label}</strong>
        {moved&&old&&(plan||advanced)&&<p>只改 1 件 · 平移 {metres(dist(horizontal(moved.position),horizontal(old.position)))}{original?' · 橙色轮廓为原位置':''}</p>}
        <div><button aria-label={compare?'返回预览':'对照原版'} title={compare?'返回预览':'对照原版'} aria-pressed={compare} onClick={()=>{clearTravel();toggle(!compare)}}><Layers2/>{plan&&(compare?'返回预览':'对照原版')}</button>
          <button onClick={()=>finish(false)}><X/>放弃</button>
          <button className="pl-green" disabled={compare} onClick={()=>finish(true)}><Check/>{incoming?'确认打开':'确认修改'}</button></div>
      </footer>}
    </aside>
  </main>
}
