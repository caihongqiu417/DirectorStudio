import './schema-runtime.js'
import {blank,makeId} from '../../sdk/model.js'
import {Session} from '../../sdk/session.js'
import {openProject,saveProject,clean,download} from '../../app/files.js'
import {pigment,writeLayers,type Brush} from './layers.js'
import {Stage,createWork,type Work} from './stage.js'
import {publish} from './publish.js'

const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const input=(id:string)=>el<HTMLInputElement>(id)
const button=(id:string)=>el<HTMLButtonElement>(id)
const focus=el<HTMLSelectElement>('focus')
const presets:Record<Brush['tool'],[number,number,number,string]>={
  age:[85,26,95,'#443021'],dye:[38,68,86,'#19756e'],trim:[45,93,100,'#e6b04d'],erase:[32,85,100,'#f3e6cb']
}
let tool:Brush['tool']='age'
const brush=():Brush=>({tool,width:+input('width').value/100,hardness:+input('hardness').value/100,
  opacity:+input('opacity').value/100,color:input('color').value})
function sample(){
  const b=brush()
  for(const id of ['width','hardness','opacity'])el(id+'Value').textContent=input(id).value+(id==='width'?' 厘米':'%')
  for(const btn of document.querySelectorAll<HTMLButtonElement>('[data-tool]'))btn.setAttribute('aria-pressed',String(btn.dataset.tool===tool))
  for(const btn of document.querySelectorAll<HTMLButtonElement>('[data-color]'))btn.setAttribute('aria-pressed',String(btn.dataset.color===b.color))
  const c=el<HTMLCanvasElement>('ink'),ctx=c.getContext('2d')!,img=ctx.createImageData(c.width,c.height)
  const n=parseInt(b.color.slice(1),16)
  for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
    const i=(y*c.width+x)*4,h=(y-c.height/2)*b.width/81,s=x*b.width/81
    const alpha=pigment(b,Math.abs(h),s,s,h)/255
    for(let k=0;k<3;k++){
      const paper=[176,164,142][k]+(x*13+y*1237)%13
      img.data[i+k]=b.tool==='erase'?58*(1-alpha)+paper*alpha:paper*(1-alpha)+(n>>(16-k*8)&255)*alpha
    }
    img.data[i+3]=255
  }
  ctx.putImageData(img,0,0)
}
for(const [color,name] of [['#443021','深褐'],['#87412b','锈红'],['#597243','苔绿'],['#19756e','松青'],['#284565','靛蓝'],['#e6b04d','赭金'],['#f3e6cb','米白']]){
  const swatch=document.createElement('button')
  swatch.dataset.color=color;swatch.title=name;swatch.style.background=color
  swatch.onclick=()=>{input('color').value=color;sample()}
  el('palette').insertBefore(swatch,input('color'))
}
function select(key:Brush['tool']){
  tool=key
  const values=presets[tool]
  for(const [i,id] of ['width','hardness','opacity','color'].entries())input(id).value=String(values[i])
  el('palette').hidden=tool==='erase'
  sample()
}
for(const btn of document.querySelectorAll<HTMLButtonElement>('[data-tool]'))btn.onclick=()=>{
  const b=brush()
  presets[tool]=[Math.round(b.width*100),Math.round(b.hardness*100),Math.round(b.opacity*100),b.color]
  select(btn.dataset.tool as Brush['tool'])
}
for(const id of ['width','hardness','opacity','color'])input(id).oninput=sample
select('age')

let work:Work
let proposal:{work:Work,mode:'open'|'build'|'undo'|'redo'}|undefined
let vacant:Work|undefined,restore:Work|undefined
let compare=false,busy=false
const stage=new Stage(el<HTMLCanvasElement>('view'),{brush,allowed:()=>!busy&&!proposal&&!compare&&
  !!work&&(!work.history.pending||work.history.pending.reason==='paint'),changed:update})
function update(text?:string){
  const current=proposal?.work??work
  const p=work.history.pending,waiting=!!(p||proposal)
  document.body.dataset.ready=String(!busy)
  document.body.dataset.pending=String(waiting)
  el('name').textContent=current.project.world.title
  el('state').textContent=compare?'正在看原版':waiting?'等待确认':'当前工程'
  el('count').textContent=current.history.current.cursor+' 笔'
  el('build').hidden=!!current.project.world.nodes.length||waiting||!!work.history.head.cursor||busy
  for(const id of ['compare','ok','cancel'])button(id).disabled=!waiting||busy
  button('compare').textContent=compare?'返回预览':'对照原版'
  button('ok').disabled=compare||!waiting||busy
  for(const id of ['open','undo','redo','export'])button(id).disabled=waiting||busy
  button('undo').disabled||=!work.history.head.cursor&&!vacant
  button('redo').disabled||=work.history.head.cursor===work.history.head.strokes.length&&!restore
  button('save').disabled=busy
  if(text!==undefined)el('note').textContent=text.replace(/^Error: /,'')
}
function refresh(){
  const current=compare?work:proposal?.work??work
  current.paint.show(compare?current.history.head:current.history.current)
  stage.show(current)
}
function options(current:Work){
  const nodes=current.view.site.objects.filter(n=>current.receivers.parts.has(n.id))
  focus.replaceChildren(new Option('地面',''),...nodes.map(n=>new Option(n.name+(n.locked?' · 锁定':''),n.id)))
  focus.value=(nodes.find(n=>n.body.kind==='building')??nodes[0])?.id??''
}
async function run(label:string,fn:()=>Promise<void>){
  if(busy||stage.active)return
  busy=true
  el('busy').textContent=label;el('busy').hidden=false
  if(work)update()
  try{await fn()}
  catch(e){console.error(e);el('note').textContent=String(e)}
  finally{busy=false;el('busy').hidden=true;if(work)update()}
}
function preview(other:Work,mode:NonNullable<typeof proposal>['mode']){
  proposal={work:other,mode}
  options(other);refresh();stage.aim(focus.value,focus.value?'front':'top')
  update(other.paint.missing.size?'部分表面结构已变化。未匹配的笔迹仍保留在附件中。':
    mode==='open'?'查看打开的工程。确认后替换当前工作区，磁盘原件不变。':'请检查位置与尺度。确认后可在表面落笔。')
}
for(const id of ['house','wall'])button(id).onclick=()=>run('正在搭建…',async()=>{
  const session=new Session(work.project.world)
  const draft=session.propose([{op:'insert',node:{id:makeId('form'),name:id==='house'?'小屋':'样墙',
    body:id==='house'?{kind:'building',entry:'front',roof:'gable',frame:'timber',porch:.65}:
    {kind:'shape',width:6,height:3,depth:.16,surface:'plaster'}}}])
  preview(await createWork({...work.project,world:draft.world},stage.gl),'build')
})
button('open').onclick=()=>input('file').click()
input('file').onchange=()=>{
  const file=input('file').files?.[0];input('file').value=''
  if(!file||proposal||work.history.pending)return
  void run('正在读取工程…',async()=>preview(await createWork(await openProject(file),stage.gl),'open'))
}
button('save').onclick=()=>run('正在打包已确认的版本…',async()=>{
  const {world,media,extensions}=work.project
  const ext=writeLayers(world.id,work.history.head,extensions)
  download(await saveProject(world,media,ext),clean(world.title)+'-局部上色.zaojing')
  update('已另存确认版。未采用的内容不会写入。')
})
button('export').onclick=()=>run('正在导出并回读笔迹…',async()=>{
  const {blob,result}=await publish(work.paint)
  download(blob,clean(work.project.world.title)+'-笔迹.glb')
  update('已回读 '+result.tiles+' 块贴图、'+result.triangles+' 个三角形。请在原坐标叠加。')
})
function history(delta:1|-1){
  if(stage.active)return
  if(delta===-1&&!work.history.head.cursor&&vacant){preview(vacant,'undo');return}
  if(delta===1&&restore){preview(restore,'redo');return}
  try{work.history.history(delta);refresh();update(delta===1?'预览重做这一笔。':'预览撤销这一笔。')}
  catch(e){update(String(e))}
}
button('undo').onclick=()=>history(-1)
button('redo').onclick=()=>history(1)
button('compare').onclick=()=>{
  if(stage.active)return
  compare=!compare;refresh()
  update(compare?'同一机位查看修改前的效果。':'已回到预览。')
}
function resolve(approve:boolean){
  if(stage.active)return
  compare=false
  if(proposal){
    const {work:next,mode}=proposal
    if(approve){
      if(mode==='open'){
        work.dispose();vacant?.dispose();restore?.dispose()
        vacant=undefined;restore=undefined
      }else if(mode==='undo'){restore=work;vacant=undefined}
      else{vacant=work;if(restore&&restore!==next)restore.dispose();restore=undefined}
      work=next
    }else if(mode==='build'||mode==='open')next.dispose()
    proposal=undefined;options(work)
  }else{
    const p=work.history.pending!
    work.history.resolve(p.id,approve)
    if(approve&&p.reason==='paint'){restore?.dispose();restore=undefined}
  }
  refresh()
  update(work.paint.missing.size?'存在无法匹配的笔迹，已保留原数据，暂不能导出。':approve?'已采用。可以继续画，或另存工程。':'已放弃预览。')
}
button('ok').onclick=()=>resolve(true)
button('cancel').onclick=()=>resolve(false)
focus.onchange=()=>stage.aim(focus.value,'front')
for(const id of ['front','back','top','all'] as const)button(id).onclick=()=>stage.aim(focus.value,id)
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'){if(stage.active)stage.cancel();else button('cancel').click()}
  if(e.ctrlKey||e.metaKey){
    const btn=({s:'save',z:e.shiftKey?'redo':'undo',y:'redo'} as Record<string,string>)[e.key.toLowerCase()]
    if(btn){e.preventDefault();button(btn).click()}
  }
})
await run('正在准备场景…',async()=>{
  work=await createWork({world:blank('空地'),media:new Map()},stage.gl)
  options(work);stage.show(work);stage.aim('','top')
  update('先试一笔。转动镜头后，可在另一面接着画。')
})
