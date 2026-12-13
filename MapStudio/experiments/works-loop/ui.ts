import {blank,type XYZ} from '../../sdk/model.js'
import {saveProject,openProject,download,type Project} from '../../app/files.js'
import {Stage} from './stage.js'
import {Editor,report,bend} from './author.js'
import {workshopKit} from './models.js'
import {rules,views,stockCount,stockTime,example,templates,location} from './content.js'
import {port,type Graph} from './flow.js'
import {cursor,draw,drawGround,ink,point} from './plan.js'
import {compareWalk,type WalkImpact} from './walking.js'
import {Ground} from '../../sdk/land.js'

const btn=(name:string)=>document.getElementById(name) as HTMLButtonElement
const file=document.querySelector<HTMLInputElement>('#file')!,camera=document.querySelector<HTMLSelectElement>('#camera')!
const kit=await workshopKit()
function edit(p:Project={world:blank(),media:new Map()}){return new Editor(p,kit,rules,stockTime,stockCount)}
let editor=edit(),candidate:Editor|undefined,compare=false,tool=-1,busy=false,playing=false,serial=0
const stage=new Stage(document.querySelector('#scene')!,kit)
const active=()=>!compare&&candidate?candidate:editor
const shown=()=>!compare&&editor.session.preview?editor.session.preview.world:active().session.world
const graph=()=>active().data(shown()).graph
const pending=()=>!!(candidate||editor.session.preview)
const summary=()=>report(shown(),graph(),rules,new Set(active().data(shown()).nodes.map(n=>n.id)))
let shot=0
function msg(value:string,error=false){
  btn('msg').textContent=value;btn('msg').className=error?'error':''
}
const walking=new WeakMap<object,WalkImpact|undefined>()
function showWalk(){
  const status=btn('walkNotice'),s=editor.session,draft=s.preview
  ink.querySelector('#walkPin')?.remove()
  status.hidden=true;status.replaceChildren()
  if(compare||!draft||candidate||!editor.routeFile)return
  if(!walking.has(draft))walking.set(draft,compareWalk(s.world,draft.world,editor.routeFile))
  const effect=walking.get(draft)
  if(!effect)return
  const labels={clear:'原来的步行路线还能走',lost:'原来能走，这次改动会挡路',detour:'原路有阻挡，行人可以绕行',
    alreadyBlocked:'原来的步行路线仍未接通',restored:'改动后，行人可以通过了',unknown:'没能查清步行路线，请先核对'}
  status.hidden=false;status.dataset.state=effect.state
  status.textContent='预览 · '+labels[effect.state]
  if(!('hit' in effect)||!effect.hit)return
  const {at,reason}=effect.hit
  const reasons={overhead:'下方太低',obstacle:'挡住了路',slope:'坡太陡',narrow:'路太窄',step:'台阶太高',drop:'落差太大',
    boundary:'超过边界',water:'水太深',jump:'跳不过去',region:'区域不可走',unsupported:'没有落脚处'}
  const detail=document.createElement('small')
  detail.textContent=(effect.name?effect.name+' ':'这里')+reasons[reason]+'　X '+at[0].toFixed(2)+' / Z '+at[2].toFixed(2)+' 米'
  status.append(detail)
  const ring=document.createElementNS(ink.namespaceURI,'g')
  ring.setAttribute('transform','translate('+point(at)+')')
  ring.setAttribute('pointer-events','none')
  ring.setAttribute('id','walkPin')
  ring.innerHTML='<circle r="19" fill="#571905" stroke="#fff" stroke-width="5"/><circle r="16" fill="#cf461a"/><text text-anchor="middle" fill="white" y="8" font-size="24" font-weight="bold">!</text>'
  ink.append(ring)
}
function showReview(){
  btn('accept').disabled=compare
  btn('compare').textContent=compare?'返回预览':'对照原版'
  showWalk()
}
function refresh(text?:string,failed=false){
  serial++;playing=false;refreshControls()
  const w=shown(),g=graph(),s=editor.session,p=pending()
  btn('scene').hidden=true;btn('plan').hidden=false;camera.hidden=true
  btn('flat').className='on';btn('look').className=''
  btn('title').textContent=w.title
  btn('tag').textContent=p?(compare?'原版':'预览 · 待确认'):'已确认 · '+w.nodes.length+' 个对象'
  btn('meter').textContent='每格 1 米　·　朝上为 −Z'
  for(const key of ['compare','accept','discard'])btn(key).hidden=!p
  btn('undo').disabled=p||!s.canUndo;btn('redo').disabled=p||!s.canRedo
  btn('terrain').disabled=p||w.nodes.length>0;btn('load').disabled=p
  btn('save').disabled=p;btn('start').disabled=!g.links.length
  btn('cut').disabled=p||!g.links.length
  for(let i=0;i<2;i++){
    btn('add'+i).disabled=p||g.stations.some(a=>a.id===templates[i].id)
    btn('add'+i).className=tool===i?'on':''
  }
  drawGround(w,new Set(active().data(w).nodes.map(n=>n.id)))
  draw(g,tool)
  showReview()
  const check=summary(),l=check.routes[0],door=check.doors[0]
  const row=(k:string,x:number,u='m')=>'<div>'+k+'<em>'+x.toFixed(2)+' '+u+'</em></div>'
  btn('check').innerHTML=(door?row('门框每侧余量',door.side)+row('箱顶余量',door.head):'<p>放下车间后检查门洞。</p>')+
    (l?row('实际带长',l.length)+row('高差',l.points.at(-1)![1]-l.points[0][1])+row('最大坡度',check.maxGrade*100,'%')+row('首箱用时',l.length/rules.speed,'s'):'')
  msg(text??(p?((candidate?'打开工程':s.preview!.label)+'　·　可切换原版或三维检查，确认后写入。'):
    !g.stations.length?'铺设场地，或在空地直接放置设施。':!l?'放下两栋车间，从出货圆点拖到收货圆点。':'拖动 ↔ 改变坡段位置，或试送一批货。'),failed)
}
function guard(job:()=>unknown){
  if(busy)return
  try{job()}catch(err){tool=-1;refresh((err as Error).message,true)}
}
function action(id:string,f:()=>void){btn(id).onclick=()=>guard(f)}
async function task(fn:()=>Promise<void>){
  if(busy)return
  busy=true;document.body.inert=true
  try{await fn()}catch(err){refresh((err as Error).message,true)}
  finally{busy=false;document.body.inert=false}
}
action('terrain',()=>{tool=-1;editor.stage(location(editor.session.world),'铺设山谷与设备');refresh()})
action('undo',()=>{tool=-1;editor.session.undo();refresh('撤销预览　·　'+editor.session.preview!.label)})
action('redo',()=>{tool=-1;editor.session.redo();refresh('重做预览　·　'+editor.session.preview!.label)})
action('compare',()=>{
  compare=!compare
  if(btn('scene').hidden)refresh()
  else{showReview();void show(false)}
})
function decide(commit:boolean){
  if(commit&&compare)return
  if(candidate){if(commit)editor=candidate;candidate=undefined}
  else{
    const s=editor.session
    if(commit)s.approve(s.preview!.id);else s.discard(s.preview!.id)
  }
  compare=false;tool=-1;refresh(commit?'已确认。现在可以继续修改或保存工程。':'已放弃预览，工程未变。')
}
action('discard',()=>decide(false));action('accept',()=>decide(true))
action('load',()=>file.click())
file.onchange=()=>task(async()=>{
  const source=file.files?.[0];file.value=''
  if(!source)return
  candidate=edit(await openProject(source));tool=-1;shot=0;refresh()
})
action('save',()=>void task(async()=>{
  const p=editor.project()
  download(await saveProject(p.world,p.media,p.extensions),p.world.title+'.zaojing')
  msg('已导出确认版，可在造境公共工作台或这里重新打开。')
}))
for(let i=0;i<2;i++)action('add'+i,()=>{
  tool=tool===i?-1:i
  refresh(tool<0?'已取消放置':'点选平地放下'+templates[tool].name+'。虚线框仅作位置建议。')
})
action('cut',()=>{const g=structuredClone(graph());g.links=[];editor.change(g,'拆掉输送线，保留车间');refresh()})
let drag:'line'|'bend'|undefined
function endpoint(g:Graph,out:boolean){return g.stations.find(a=>a.port.role===(out?'out':'in'))!}
function near(a:XYZ,x:number,z:number){return Math.hypot(x-a[0],z-a[2])<1.65}
ink.onpointerdown=e=>guard(()=>{
  if(pending())return
  const [x,z]=cursor(e),g=structuredClone(graph())
  if(tool>=0){
    const item=structuredClone(templates[tool])
    item.at=[x,new Ground(shown()).height([x,z]),z];tool=-1;g.stations.push(item)
    editor.change(g,'放置'+item.name);refresh();return
  }
  if(g.stations.length!==2)return
  if(!g.links.length&&near(port(endpoint(g,true)),x,z))drag='line'
  if(g.links.length&&Math.abs(x-g.links[0].via[0][0])<1.7&&Math.abs(z-(g.links[0].via[0][2]+g.links[0].via[1][2])/2)<2)drag='bend'
  if(drag)ink.setPointerCapture(e.pointerId)
})
ink.onpointermove=e=>{
  const [x,z]=cursor(e),g=structuredClone(graph())
  btn('meter').textContent='X '+x.toFixed(1)+' m　 Z '+z.toFixed(1)+' m'
  if(drag==='line'){
    const a=port(endpoint(g,true)),end=port(endpoint(g,false))
    if(near(end,x,z)){
      g.links=[{id:'wl_run',from:endpoint(g,true).id,to:endpoint(g,false).id,via:bend(endpoint(g,true),endpoint(g,false),(a[0]+end[0])/2)}]
      draw(g)
    }else draw(g,-1,[x,0,z])
  }
  if(drag==='bend'){g.links[0].via=bend(endpoint(g,true),endpoint(g,false),x);draw(g)}
}
ink.onpointerup=e=>guard(()=>{
  const mode=drag;drag=undefined
  if(!mode||pending())return
  const g=structuredClone(graph()),a=endpoint(g,true),b=endpoint(g,false),[x,z]=cursor(e)
  if(mode==='line'){
    if(!near(port(b),x,z))throw Error('没有接到收货口。请拖到绿色圆点再松手。')
    g.links=[{id:'wl_run',from:a.id,to:b.id,via:bend(a,b,(port(a)[0]+port(b)[0])/2)}]
  }else g.links[0].via=bend(a,b,x)
  editor.change(g,mode==='line'?'接通两座车间':'调整中段与转台');refresh()
})
ink.onpointercancel=()=>{drag=undefined;refresh()}
for(const v of views)camera.add(new Option(v.name))
async function show(trial:boolean){
  await task(async()=>{
    const id=++serial
    playing=false;tool=-1;refreshControls()
    msg('正在绘制三维场景…')
    const w=shown(),line=summary().routes[0],view=views[shot].view
    await stage.show(w,active().media,view,1280,trial)
    btn('scene').hidden=false;btn('plan').hidden=true;camera.hidden=false
    btn('tag').textContent=pending()?(compare?'原版':'预览 · 待确认'):'已确认 · '+w.nodes.length+' 个对象'
    btn('flat').className='';btn('look').className='on'
    btn('meter').textContent=views[shot].name+'　·　实际三维视口'
    msg('切换机位检查连接与背面。回到布置后可继续修改。')
    if(!trial)return
    playing=true;refreshControls()
    // Start the stopwatch after the static colour/depth pass and shader warm-up.
    stage.frame(line,rules,0,stockCount)
    const gl=stage.gl.getContext()
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
    const start=performance.now()
    function tick(){
      if(id!==serial||!playing)return
      const t=(performance.now()-start)/1000,result=stage.frame(line,rules,t,stockCount)
      btn('meter').textContent=t.toFixed(1)+' 秒　　带速 '+rules.speed+' 米/秒　　在途 '+result.items.length+'　　送达 '+result.delivered+' / '+stockCount
      if(result.delivered<stockCount)requestAnimationFrame(tick)
      else{playing=false;refreshControls();msg('6 箱全部抵达。试送没有改动工程。')}
    }
    msg('从出货口到收货口。可切换机位重新试送。');tick()
  })
}
function refreshControls(){btn('start').textContent=playing?'■　停止试送':'▶　试送 6 箱'}
action('flat',()=>refresh());action('look',()=>void show(false))
camera.onchange=()=>{shot=camera.selectedIndex;void show(playing)}
action('start',()=>void show(!playing))
refresh()
if(locationQuery('test')){
  async function pilot(){
    const e=edit()
    e.session.approve(e.stage(location(e.session.world),'整地').id)
    const {test,p}=e.change(example(),'脚本搭建')
    e.session.approve(p.id)
    await stage.show(p.world,e.media,views[0].view,1280)
    return test.routes[0]
  }
  Object.assign(window,{pilot,stage,kit,edit,views,rules,editor:()=>editor,summary,show,shot:()=>shot})
}
function locationQuery(key:string){return new URLSearchParams(window.location.search).has(key)}
