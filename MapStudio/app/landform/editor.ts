import { blank, dist, horizontal, makeId, Session, simplify, v3, walk, type Compiled,
  type Terrain, type XYZ, type XZ } from '../../sdk/index.js'
import { compileLandform as compile, proposeTerrainRoutes, type RouteResult, type TerrainIntent, type TerrainRoute } from '../../sdk/landform/index.js'
import { openProject, saveProject, clean, download, type Project } from '../files.js'
import { renderView } from './view.js'

const el=(id:string)=>document.getElementById(id)!
const input=(id:string)=>el(id) as HTMLInputElement
const select=(id:string)=>el(id) as HTMLSelectElement
const button=(id:string)=>el(id) as HTMLButtonElement
const canvas=document.querySelector('canvas')!
const say=(message:string)=>el('feedback').textContent=message
const fmt=(v:number,digits=1)=>v.toFixed(digits)
let session=new Session(blank('空白工程')),media:Project['media']=new Map()
let original=compile(session.world),preview:Compiled|undefined,compare=false
let stroke:XZ[]=[],selection:XZ[]=[],issues:XYZ[]=[]
let mode='ink',view='top',drawing=false,version=0,plan:RouteResult|undefined,active:TerrainRoute|undefined
let revision=0
const current=()=>compare||!preview?original:preview
function draw(feet?:XYZ){
  renderView(canvas,current(),{stroke:feet?[]:stroke,selection,active:compare?undefined:active?.roadId,
    feet,issues,oblique:view!=='top',reverse:view==='back'})
  el('ruler').textContent=(compare?'原版':preview?'待确认':'已确认')+'　｜　'+current().world.terrain.span+' 米见方'
}
function stop(){
  version++
  el('progress').textContent=''
}
function state(){
  const pending=!!session.preview
  ;(el('controls') as HTMLFieldSetElement).disabled=pending
  button('save').disabled=button('open').disabled=pending
  button('approve').disabled=!pending||compare
  button('discard').disabled=button('compare').disabled=!pending
  button('compare').textContent=compare?'返回预览':'查看原版'
  button('undo').disabled=pending||!session.canUndo
  button('redo').disabled=pending||!session.canRedo
  button('play').disabled=button('return').disabled=compare
  el('source').textContent=session.world.title+' · '+session.world.nodes.length+' 个物件'
  draw()
}
function refresh(){
  const t=session.world.terrain
  select('form').value=t.form
  input('span').value=String(t.span)
  input('relief').value=String(t.relief)
  select('roads').replaceChildren(new Option('新画一条路',''))
  for(const r of original.ground.decks)if(!r.node.locked&&r.route.use!=='stairs')
    select('roads').add(new Option('改线 · '+r.node.name,r.node.id))
}
function resetOptions(){
  stop()
  plan=active=undefined
  issues=[]
  el('title').textContent='路线对照'
  el('measure').hidden=el('trouble').hidden=true
  el('trouble').removeAttribute('open')
  el('list').replaceChildren()
  el('note').textContent='从起点画到终点。可以圈出施工范围，比较整平前后的路面、路肩和挖填量。'
}
function staged(){
  compare=false
  preview=compile(session.preview!.world)
  say('正在预览「'+session.preview!.label+'」。确认后才能保存。')
  state()
}
function action(id:string,fn:()=>unknown){
  button(id).onclick=async()=>{try{await fn()}catch(e){say(e instanceof Error?e.message:String(e))}}
}
function tool(id:string){
  mode=id
  for(const m of ['area','river','ink'])button(m).classList.toggle('selected',m===id)
  el('tips').textContent=id==='area'?'在俯视图拖一圈，给路肩留些空间。':id==='river'?'拖出一条河道，河宽使用下方宽度。':'在俯视图按住鼠标画线。'
}
for(const id of ['area','ink','river'])action(id,()=>tool(id))
for(const id of ['top','side','back'])action(id,()=>{
  view=id
  for(const v of ['top','side','back'])button(v).classList.toggle('selected',id===v)
  draw()
})
action('reset',()=>{stroke=[];selection=[];resetOptions();draw()})
action('reverse',()=>{stroke.reverse();resetOptions();draw()})
action('terrain',()=>{
  const {valueAsNumber:span}=input('span'),relief=input('relief').valueAsNumber
  const form=select('form').value as Terrain['form']
  session.propose([{op:'terrain',values:{span,form,relief}}],'调整整块地形')
  resetOptions();staged()
})
for(const id of ['undo','redo'] as const)action(id,()=>{session[id]();resetOptions();staged()})
action('open',()=>input('file').click())
input('file').onchange=async()=>{
  const file=input('file').files?.[0]
  if(!file)return
  input('file').value=''
  const start=session,base=session.revision
  try{
    const project=await openProject(file)
    if(session!==start||session.revision!==base||session.preview)throw Error('工程已变化，请重新打开。')
    session=new Session(project.world)
    original=compile(session.world)
    media=project.media
    stroke=[];selection=[]
    resetOptions();refresh();state();say('已打开 '+file.name)
  }catch(e){say(String(e))}
}
action('save',async()=>{
  if(session.preview)return
  const world=session.world
  download(await saveProject(world,media),clean(world.title)+'.zaojing')
  say('已保存确认过的工程。')
})
action('compare',()=>{stop();compare=!compare;state()})
action('approve',()=>{
  if(compare||!session.preview)return
  session.approve(session.preview.id)
  original=preview!;preview=undefined
  stroke=[];selection=[]
  resetOptions();refresh();tool('ink');state();say('已确认。可以继续改线、撤销或保存工程。')
})
action('discard',()=>{
  stop()
  session.discard(session.preview!.id)
  preview=undefined;compare=false
  resetOptions();state();say('已放弃，工程保持原样。')
})
select('roads').onchange=()=>{
  const r=original.ground.roads.get(select('roads').value)
  stroke=r?r.curve.points.slice():[]
  if(r)input('width').value=String(r.width)
  resetOptions();tool('ink');draw()
}
function point(e:PointerEvent):XZ{
  const box=canvas.getBoundingClientRect(),span=session.world.terrain.span
  return [((e.clientX-box.left)/box.width-.5)*span,((e.clientY-box.top)/box.height-.5)*span]
}
canvas.onpointerdown=e=>{
  if(session.preview||view!=='top'){say('请先结束预览并切回俯视图再绘制。');return}
  canvas.setPointerCapture(e.pointerId)
  resetOptions()
  drawing=true
  if(mode==='area')selection=[point(e)]
  else stroke=[point(e)]
  draw()
}
canvas.onpointermove=e=>{
  if(!drawing)return
  const p=point(e),path=mode==='area'?selection:stroke
  if(dist(p,path.at(-1)!)>session.world.terrain.span/800){path.push(p);draw()}
}
canvas.onpointercancel=()=>{drawing=false}
canvas.onpointerup=e=>{
  if(!drawing)return
  drawing=false
  const path=mode==='area'?selection:stroke
  if(dist(point(e),path.at(-1)!)>.001)path.push(point(e))
  const cleanPath=simplify(path,.08)
  if(mode==='area')selection=cleanPath
  else stroke=cleanPath
  if(mode==='river')try{
    session.propose([{op:'insert',node:{id:makeId('river'),name:'河道',
      body:{kind:'path',use:'river',points:stroke,width:input('width').valueAsNumber}}}],'绘制河道')
    stroke=[];staged()
  }catch(e){say(String(e))}
  else say(mode==='area'?'圈选完成。路面和整平区都会检查边界。':'起点与终点已标出，下一步可以圈选范围。')
  draw()
}

// Local vocabulary only affects the visible preference picker. No inferred
// operation, grade limit, region, lock state or permission can come from text.
const preferences={
  gentle:['缓','平坦','慢','轻松','省力','不陡','平顺','好爬','坡小'],
  short:['短','近路','快','直达','少走','省时','抄近'],
  preserve:['原景','原貌','少挖','少填','自然','少改','少动土'],
  stroke:['笔迹','原线','照着','手画','沿线']
}
input('question').oninput=()=>{
  const text=input('question').value
  const ranked=Object.entries(preferences).map(([key,terms])=>({key,
    score:terms.reduce((n,t)=>n+(text.includes(t)?t.length:0),0)})).sort((a,b)=>b.score-a.score)
  if(ranked[0].score>ranked[1].score){
    select('rank').value=ranked[0].key
    say('本地词语匹配为「'+select('rank').selectedOptions[0].text+'」。路宽、坡限和架桥许可请看下方设置。')
  }else say('暂时无法判断偏好，请用下方选项指定。')
}
function profile(r:TerrainRoute){
  el('measure').hidden=false
  let run=0
  const data=r.points.map((p,i)=>{
    if(i)run+=dist(horizontal(p),horizontal(r.points[i-1]))
    return {y:p[1],old:original.ground.height(horizontal(p)),run}
  })
  const delta=data.at(-1)!.y-data[0].y
  const low=Math.min(...data.map(p=>Math.min(p.y,p.old))),high=Math.max(...data.map(p=>Math.max(p.y,p.old)))
  const line=(key:'y'|'old')=>data.map(p=>
    fmt(44+p.run*250/run)+','+fmt(98-(p[key]-low)*80/Math.max(.01,high-low))).join(' ')
  el('profile').innerHTML='<path d="M44 18H294M44 98H294" stroke="#395951"/>'+
    '<polyline fill="none" stroke="#a0b6b3" stroke-width="2" points="'+line('old')+'"/>'+
    '<polyline fill="none" stroke="#ffca77" stroke-width="2.4" points="'+line('y')+'"/>'+
    '<g fill="#d9e5d7" font-size="12"><text y="22">'+fmt(high)+'</text><text y="101">'+fmt(low)+'</text></g>'
  const direction=Math.abs(delta)<.01?'起点与终点等高':'终点比起点'+(delta>0?'高 ':'低 ')+fmt(Math.abs(delta),2)+' 米'
  el('detail').innerHTML='<em>'+direction+'</em><p>最窄 '+fmt(r.widthM,2)+' 米　'+(r.headroomM===null?'上方无遮挡':'净高 '+fmt(r.headroomM,2)+' 米')+
    '</p><p>最大挖深 '+fmt(r.earth.cutM,2)+' 米　填高 '+fmt(r.earth.fillM,2)+' 米</p>'+
    '<p>偏离笔迹最远 '+fmt(r.deviationM)+' 米。双向试走通过。</p>'
}
function choose(r:TerrainRoute,b:HTMLButtonElement,label:string){
  stop()
  issues=[]
  if(session.preview)session.discard(session.preview.id)
  session.propose(r.ops,label,revision)
  active=r
  for(const option of el('list').children)option.classList.toggle('selected',option===b)
  profile(r);staged()
}
function option(r:TerrainRoute,warning=''){
  const b=document.createElement('button')
  b.dataset.kind=r.kind
  b.innerHTML='<span>'+r.badges.slice(0,2).join(' · ')+'</span><b>'+r.label+'</b>'+
    '<div>'+fmt(r.lengthM)+' 米　最陡 '+fmt(r.maxGrade*100,2)+'%</div>'+
    '<small>挖 '+fmt(r.earth.cutM3)+' / 填 '+fmt(r.earth.fillM3)+' m³　约 '+fmt(r.earth.areaM2,0)+' m²</small>'
  if(warning){
    const text=document.createElement('em')
    text.textContent=warning+' 点击单独预览'
    b.prepend(text,document.createElement('br'))
  }
  b.onclick=()=>choose(r,b,warning+r.label)
  el('list').append(b)
}
action('plan',()=>{
  if(stroke.length<2){say('请先画一条有起终点的路线。');return}
  resetOptions()
  revision=session.revision
  const intent:TerrainIntent={stroke:input('xyz').checked?stroke.map(p=>v3(p,original.ground.height(p))):stroke,
    selection:selection.length?selection:undefined,preference:select('rank').value as TerrainIntent['preference'],
    width:input('width').valueAsNumber,replaceId:select('roads').value||undefined}
  plan=proposeTerrainRoutes(original,intent,{maxGrade:input('grade').valueAsNumber/100,allowBridge:input('bridge').checked})
  const {candidates,adjustments}=plan
  el('title').textContent=candidates.length?'可走的路线 · '+candidates.length:'当前范围未找到可走路线'
  el('note').textContent=candidates.length?'挖填为估算，面积指地面高差达到 1 毫米的区域。':adjustments.length?'已保留原条件。点击上方建议可单独预览。':'可以移动起终点，或重新圈出更宽的范围。'
  for(const r of candidates)option(r)
  for(const a of adjustments)option(a.preview,a.message)
  el('trouble').hidden=!plan.issues.length
  el('issues').replaceChildren()
  const seen=new Set<string>()
  for(const issue of plan.issues){
    if(seen.has(issue.message))continue
    seen.add(issue.message)
    const p=document.createElement('p')
    const kind=issue.kind?{follow:'贴地',grade:'整平',switchback:'绕行',bridge:'跨越'}[issue.kind]:''
    p.textContent=(kind?kind+' · ':'')+issue.message+(issue.at?' X '+fmt(issue.at[0])+'，Z '+fmt(issue.at[2]):'')
    el('issues').append(p)
  }
  if(candidates.length)(el('list').firstElementChild as HTMLButtonElement).click()
  else{
    issues=plan.issues.flatMap(i=>i.at?[i.at]:[])
    el('trouble').setAttribute('open','')
    say(adjustments[0]?.message??plan.issues[0]?.message??'请调整范围。')
    draw()
  }
})
function travel(reverse:boolean){
  if(!preview||!active||compare)return
  stop()
  const run=version,site=preview
  const points=reverse?active.points.slice().reverse():active.points
  let feet=points[0],i=1,length=0
  const started=performance.now()
  function frame(now:number){
    if(run!==version)return
    const wanted=(now-started)*2.7/1000
    while(i<points.length&&length<wanted){
      const a=points[i-1],b=points[i]
      feet=walk(site,feet,b[0]-a[0],b[2]-a[2])
      if(Math.hypot(feet[0]-b[0],feet[1]-b[1],feet[2]-b[2])>1e-5){
        issues=[feet];draw(feet);say('受阻，已在地图标出。');return
      }
      length+=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])
      i++
    }
    draw(feet)
    el('progress').textContent=(i===points.length?'已抵达':'试走中')+'　'+fmt(length)+' 米　'+fmt((now-started)/1000)+' 秒'
    if(i<points.length)requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
action('play',()=>travel(false))
action('return',()=>travel(true))
tool('ink');button('top').classList.add('selected');refresh();resetOptions();state()
say('从空白工程开始，先预览地形，或打开已有工程。')
