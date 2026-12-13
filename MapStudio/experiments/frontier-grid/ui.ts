import {clean,download,openProject,saveProject} from '../../app/files.js'
import {Editor,shots} from './build.js'
import {makeKit} from './models.js'
import {blankLike,stamp,endpoints,reach,segment,tile,xy,type Board} from './grid.js'
import {brushes,example,strokes} from './content.js'
import {defaultProfile,rules} from './rules.js'
import {Stage} from './stage.js'

const el=(id:string)=>document.getElementById(id)!
const input=(id:string)=>el(id) as HTMLInputElement
const on=(id:string,value:boolean)=>el(id).classList.toggle('on',value)
const report=(err:unknown)=>el('message').textContent=err instanceof Error?err.message:String(err)
const svg=document.querySelector('svg')!,canvas=document.querySelector('canvas')!
const action=document.querySelector('section')!,bar=document.querySelector('nav')!
async function main(){
 const kit=await makeKit(),stage=new Stage(canvas,svg)
 let ed=new Editor(kit,blankLike(example(),'_')),pending:Editor|undefined
 let step=0,candidateStep=0
 let comparing=false,range=false,reverse=false,busy=false,cleanView=false
 let brush=['.'],tool='草甸',kind='front',marks=new Set<number>(),last=-1
 let drag:{mode:number,x:number,y:number}|undefined
 const preview=()=>pending||ed.session.preview
 const showing=()=>!comparing&&pending?pending:ed
 const current=()=>comparing?ed.grid:showing().draft
 const doc=()=>!comparing&&ed.session.preview?ed.session.preview.world:showing().session.world
 const profile={...defaultProfile}
 const measure=(b:Board)=>{
  const [a,z]=endpoints(b,rules)
  return reach(b,rules,reverse?z:a,reverse?a:z,profile)
 }
 let results=measure(ed.grid)
 function overlay(){
  const b=current()
  stage.overlay(b,!cleanView&&range,!cleanView&&!doc().nodes.length,results.range,results.path,marks)
 }
 function draw(){stage.draw();overlay()}
 function look(){
  const b=current(),idx=({near:0,rear:1,top:2,front:3} as Record<string,number>)[kind]
  const view=shots(b)[idx??3].view
  if(idx!==0){
   const aspect=canvas.clientWidth/canvas.clientHeight
   const factor=Math.max(1,1.75/aspect)*(b.kind==='square'?1.07:1)
   view.eye=view.eye.map((v,i)=>view.target[i]+(v-view.target[i])*factor) as typeof view.eye
  }
  stage.look(view)
 }
 function controls(){
  const active=!!preview(),b=current(),session=ed.session
  document.body.dataset.ready=String(!busy)
  document.body.dataset.review=String(active)
  document.body.dataset.cells=String(doc().nodes.length)
  for(const name of ['open','layer','sample','undo','redo','empty','save'])input(name).disabled=busy||active
  if(!session.canUndo)input('undo').disabled=true
  if(!session.canRedo)input('redo').disabled=true
  for(const name of ['compare','confirm','cancel'])input(name).disabled=busy
  if(comparing)input('confirm').disabled=true
  input('tools').disabled=busy||active
  el('layer').textContent='分层摆入 · '+strokes[step].name
  action.hidden=!active||cleanView
  bar.hidden=el('hint').hidden=cleanView
  action.querySelector('span')!.textContent=comparing?'原版':pending?'打开工程':(session.preview?.mode==='undo'?'撤销 · ':session.preview?.mode==='redo'?'重做 · ':'预览 · ')+(session.preview?.label??'')
  el('compare').textContent=comparing?'返回预览':'看原版'
  el('hint').textContent=busy?'正在更新…':!doc().nodes.length?'从空白开始 · 拖动画地或摆入群岛':(b.kind==='hex'?'六角':'方格')+'  '+b.rows[0].length+' × '+b.rows.length+'  /  '+b.metres+' 米  ·  '+(active?comparing?'原版':'预览中':tool)
  el('overlay').textContent=range?'收起范围':'显示范围'
  on('hex',b.kind==='hex');on('square',b.kind==='square');on('overlay',range)
  input('size').value=String(b.metres)
  for(const id of ['front','rear','top','near'])on(id,id===kind)
  updateStats()
 }
 function updateStats(){
  const b=current(),m=results=measure(b),prev=measure(ed.grid)
  el('direction').textContent=(reverse?'青城 到 赤城':'赤城 到 青城')+' · 队宽 '+profile.width+' 米'
  const fields=[['可达格数',m.range.length],['可采集点',m.resources.length],['最少行动点',isFinite(m.cost)?m.cost:'—'],['路线长度',isFinite(m.cost)?m.metres+' m':'—']]
  el('stats').innerHTML=fields.map(([title,count])=>'<div>'+title+'<b>'+count+'</b></div>').join('')
  const delta=m.range.length-prev.range.length
  el('delta').textContent=endpoints(b,rules).includes(-1)?'放下赤城与青城即可测路。':(!isFinite(m.cost)?'两座城之间没有通路。':m.cost>profile.points?'路线超出本轮行动力。':'本轮可到达对岸。')+
   (preview()&&!comparing?' 原版 '+prev.range.length+' 格，变化 '+(delta>0?'+':'')+delta+' 格。':'')
 }
 async function refresh(frame=false){
  await stage.load(doc(),showing().blobs,current())
  if(frame)look()
  controls();draw()
 }
 async function task(fn:()=>void|Promise<void>){
  if(busy)return
  busy=true;report('');controls()
  try{await fn()}catch(err){
   report(err);comparing=false;pending=undefined
   if(ed.session.preview)ed.session.discard(ed.session.preview.id)
   await refresh()
  }finally{busy=false;controls()}
 }
 function change(next:Board,label:string,frame=false){
  if(preview())return
  return task(async()=>{ed.preview(next,label);await refresh(frame)})
 }
 function button(id:string,fn:()=>void){el(id).onclick=fn}
 function select(rows:string[],name:string){
  tool=name;brush=rows
  document.querySelectorAll('.grid button').forEach(v=>v.classList.toggle('on',v.textContent===name))
  controls()
 }
 for(const [key,r] of Object.entries(rules)){
  const btn=document.createElement('button')
  btn.innerHTML='<i style="background:'+r.color+'"></i>'+r.name
  btn.title=r.cost?'行动点 '+r.cost:'不可通行'
  btn.onclick=()=>select([key],r.name)
  el('paint').append(btn)
 }
 for(const item of brushes){
  const btn=document.createElement('button')
  btn.textContent=item.name
  btn.onclick=()=>select(item.rows.map(r=>r.replaceAll('_',' ')),item.name)
  el('brush').append(btn)
 }
 for(const id of ['hex','square'] as const)button(id,()=>{
  if(ed.grid.kind===id)return
  if(!ed.session.world.nodes.length&&!ed.session.canUndo&&!ed.session.canRedo){
   ed=new Editor(kit,{...ed.grid,kind:id});look();controls();draw()
  }else void change({...ed.grid,kind:id},'换格网')
 })
 input('size').onchange=()=>void change({...ed.grid,metres:+input('size').value},'调整比例',true)
 button('layer',()=>{
  const b=ed.grid,src=example(b.kind,b.metres)
  if(b.rows.length!==src.rows.length||b.rows[0].length!==src.rows[0].length){report('分层素材尺寸与本图不匹配。');return}
  const {name,from,to,keep}=strokes[step]
  const rows=src.rows.map((r,y)=>[...r].map((v,x)=>from.includes(v)?(keep?.includes(v)?v:to??v):b.rows[y][x]).join(''))
  if(rows.join()===b.rows.join()){step=(step+1)%strokes.length;controls();return}
  candidateStep=(step+1)%strokes.length
  void change({...b,rows},name)
 })
 button('sample',()=>void change(example(ed.grid.kind,ed.grid.metres),'摆入群岛',false))
 button('empty',()=>void change(blankLike(ed.grid,'_'),'清空地块'))
 button('compare',()=>void task(async()=>{comparing=!comparing;await refresh()}))
 button('confirm',()=>void task(async()=>{
  if(comparing)return
  if(ed.session.preview?.label===strokes[step].name)step=candidateStep
  if(pending){ed=pending;pending=undefined}
  else ed.session.approve(ed.session.preview!.id)
  controls();overlay()
 }))
 button('cancel',()=>void task(async()=>{
  comparing=false
  if(!pending)ed.session.discard(ed.session.preview!.id)
  pending=undefined;await refresh(true)
 }))
 for(const id of ['undo','redo'] as const)button(id,()=>void task(async()=>{ed.session[id]();await refresh(ed.grid.metres!==ed.draft.metres)}))
 button('save',()=>void task(async()=>{
  const p=ed.project()
  download(await saveProject(p.world,p.media,p.extensions),clean(p.world.title)+'.zaojing')
 }))
 button('open',()=>input('load').click())
 input('load').onchange=()=>void task(async()=>{
  const file=input('load').files?.[0];input('load').value=''
  if(!file)return
  const project=await openProject(file)
  pending=await Editor.open(kit,project)
  await refresh(true)
  if(project.world.nodes.some(n=>n.body.kind!=='prop'))report('此视口只显示静态物件，其他类型请在公共工作台检查。')
 })
 button('overlay',()=>{range=!range;controls();overlay()})
 button('reverse',()=>{reverse=!reverse;range=true;controls();overlay()})
 input('budget').oninput=()=>{
  profile.points=+input('budget').value;el('points').textContent=String(profile.points)
  range=true;controls();overlay()
 }
 for(const id of ['front','rear','top','near'])button(id,()=>{kind=id;look();controls();draw()})
 function cleanMode(){
  cleanView=!cleanView
  const main=canvas.parentElement!
  main.style.cssText=cleanView?'position:fixed;inset:0;z-index:20':''
  controls();stage.resize();if(kind)look();draw()
 }
 button('clean',cleanMode)
 addEventListener('keydown',e=>{if(e.key==='Escape'){if(cleanView)cleanMode();else if(preview())el('cancel').click()}})
 const cell=(e:PointerEvent)=>{
  const id=document.elementFromPoint(e.clientX,e.clientY)?.getAttribute('data-cell')
  return id===null||id===undefined?-1:+id
 }
 function mark(i:number){
  if(i<0||i===last)return
  if(last<0)marks.add(i)
  else for(const n of segment(ed.grid,last,i))marks.add(n)
  last=i;overlay()
 }
 svg.oncontextmenu=e=>e.preventDefault()
 svg.onpointerdown=e=>{
  if(busy||drag||(!e.button&&(preview()||cleanView)))return
  e.preventDefault()
  svg.setPointerCapture(e.pointerId)
  drag={mode:e.button,x:e.clientX,y:e.clientY}
  if(!e.button)mark(cell(e))
 }
 svg.onpointermove=e=>{
  if(!drag){
   const i=cell(e)
   if(i>=0&&!busy&&!cleanView){
    const b=current(),[x,y]=xy(b,i),k=rules[tile(b,i)]
    el('hint').textContent='第 '+(x+1)+' 列 · 第 '+(y+1)+' 行　'+k.name+'　'+(k.cost?k.cost+' 点':'不可通行')+(!preview()?'　/　画 '+tool:'')
   }
   return
  }
  if(drag.mode===0)mark(cell(e))
  else{
   stage.rotate(e.clientX-drag.x,e.clientY-drag.y,drag.mode)
   drag.x=e.clientX;drag.y=e.clientY;kind='';draw()
  }
 }
 svg.onpointerup=e=>{
  if(!drag)return
  if(!drag.mode){
   mark(cell(e))
   if(marks.size){
    const b=ed.grid
    let next=stamp(b,marks,brush)
    if(brush.length===1&&rules[brush[0]]?.owner)range=true
    if(brush.length===1&&['start','goal'].includes(rules[brush[0]]?.role??'')){
     const key=brush[0],single={...b,rows:b.rows.map(r=>r.replaceAll(key,'.'))}
     next=stamp(single,[last],[key])
    }
    marks.clear();last=-1;overlay()
    void change(next,tool)
   }
  }
  drag=undefined
 }
 svg.onpointercancel=()=>{drag=undefined;last=-1;marks.clear();overlay()}
 svg.onwheel=e=>{e.preventDefault();stage.zoom(e.deltaY);draw()}
 new ResizeObserver(()=>{stage.resize();draw()}).observe(canvas.parentElement!)
 stage.resize();select(['.'],'草甸')
 await task(()=>refresh(true))
}
main().catch(err=>{report(err);console.error(err)})
