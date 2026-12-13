import {createEditSession,project,fit} from './model.mjs'
import {camera} from './camera.mjs'
import {clamp} from '../math.mjs'

const $=id=>document.getElementById(id)
const examples=JSON.parse($('examples').textContent)
const url=URL.createObjectURL(new Blob([WORKER_SOURCE],{type:'text/javascript'}))
const worker=new Worker(url)
const painters=Array.from(document.querySelectorAll('canvas'),camera)
const titles={hand:'手撑',foot:'足底',back:'背靠',seat:'坐撑'}
const side=s=>s==='Right'?'右':s==='Left'?'左':''
const label=c=>side(c.side)+(c.slide?'掌滑动':titles[c.kind])
const mm=v=>Math.abs(v)<.00005?'0.0 mm':(v*1000).toFixed(1)+' mm'
const btn=(title,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=title;b.onclick=fn;return b}
let timer,serial=0,pendingTask,session,source,active,saved,box,dirty=false
let busy=false,tick=0,first=0,last=0,view=0,yaw=0,zoom=1,playing=false,loop=true,baseTime=0,baseFrame=0
let draftToken=0,selection='0',editTimer,staged,animation
const controls=[
  ['height','座面顶高',20,75,1,100,'cm'],['x','横向走位 X',-30,30,.5,100,'cm'],
  ['z','纵向走位 Z',-30,30,.5,100,'cm'],['yaw','绕 Y 转身',-45,45,.5,180/Math.PI,'°']
]
for(const [key,title,min,max,step] of controls){
  const row=document.createElement('label')
  row.className='control'
  row.innerHTML='<span>'+title+'<output id="'+key+'Out"></output></span><input aria-label="'+title+'" id="'+key+'" type="range" min="'+min+'" max="'+max+'" step="'+step+'">'
  $('controls').append(row)
  $(key).oninput=change
}
$('enabled').oninput=change
function notify(message){
  $('toast').textContent=message
  $('toast').hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>$('toast').hidden=true,5900)
}
function refreshButtons(){
  const lock=busy||!session
  const editing=!!staged&&pendingTask?.op!=='audit'
  for(const [key] of controls)$(key).disabled=lock&&!editing||key==='height'&&!source?.surfaces.some(b=>b.supports.includes('seat'))
  $('enabled').disabled=lock&&!editing
  $('approve').disabled=lock||!staged
  $('discard').disabled=lock||!staged
  $('undo').disabled=lock||!!staged||!session?.canUndo
  $('redo').disabled=lock||!!staged||!session?.canRedo
  $('audit').disabled=lock
  for(const id of ['save','deliver','open','preset'])$(id).disabled=lock||!!staged
  for(const id of ['prev','play','next','markIn','markOut','whole','seek','issues'])$(id).disabled=lock
  $('busy').hidden=!busy
  $('status').textContent=busy?'计算中':staged?'预览中 · 尚未确认':dirty?'已确认 · 请保存工程':'本地运行 · 不上传素材'
  $('rightTitle').textContent=(staged?({edit:'修改预览',undo:'撤销预览',redo:'重做预览'})[staged.mode]:'当前版本')+(active?.edit.enabled?'':' · 约束关闭')
  $('leftTitle').textContent=$('compare').value==='saved'?'已确认版':'原动捕 · 约束关闭'
}
function renderControls(edit){
  for(const [key,,min,max,,factor,unit] of controls){
    const value=Number((edit[key]*factor).toFixed(2))
    $(key).min=Math.min(min,value)
    $(key).max=Math.max(max,value)
    $(key).value=value
    $(key+'Out').textContent=value+' '+unit
    $(key).disabled=key==='height'&&!source.surfaces.some(b=>b.supports.includes('seat'))
    if($(key).disabled)$(key+'Out').textContent='无座面'
  }
  $('enabled').checked=edit.enabled
}
function change(event){
  if(!session||busy&&!staged)return
  pause()
  const edit={...(staged?.project??session.project),enabled:$('enabled').checked}
  for(const [key,,,,,factor,unit] of controls){
    if($(key).disabled||key!==event.target.id)continue
    edit[key]=Number($(key).value)/factor
    $(key+'Out').textContent=$(key).disabled?'无座面':$(key).value+' '+unit
  }
  staged=session.propose(edit)
  startPreview()
}
function startPreview(){
  pause()
  clearTimeout(editTimer)
  const token=++draftToken
  busy=true
  $('busy').textContent='正在计算预览…'
  refreshButtons()
  editTimer=setTimeout(()=>request({op:'preview',edit:staged.project,token}),120)
}
function request(m){
  busy=true
  pendingTask={...m,id:++serial}
  refreshButtons()
  worker.postMessage(pendingTask)
}
worker.onerror=e=>{busy=false;refreshButtons();notify('工作线程失败，请重新打开文件。'+e.message)}
worker.onmessage=({data:r})=>{
  const m=pendingTask
  if(r.id!==serial||m.token&&m.token!==draftToken)return
  busy=false
  if(r.error){
    if(staged&&m.op==='preview'){session.discard(staged.id);staged=undefined;active=saved;renderControls(saved.edit);update()}
    $('preset').value=selection
    refreshButtons()
    notify(r.error)
    return
  }
  if(m.op==='audit'){
    refreshButtons()
    showAudit(r.result)
    return
  }
  if(m.op==='deliver'){
    refreshButtons()
    download(r.result,m.bvh?'.bvh':'.take.json')
    return
  }
  if(r.source){
    source=r.source
    session=createEditSession(source)
    staged=undefined
    dirty=false
    saved=r.take
    first=0
    last=source.raw.length-1
    tick=saved.plan.contacts.find(c=>c.kind==='seat')?.start??0
    $('seek').max=last
    selection=m.selection??'custom'
    $('preset').value=selection
    $('custom').hidden=selection!=='custom'
    $('custom').textContent=source.name
    $('meta').textContent=source.name+'  ·  '+source.raw.length+' 帧  ·  '+Number(source.fps.toFixed(3))+' fps  ·  关节代理'
    $('meta').title=source.credit
    view=0;yaw=0;zoom=1
    setView(0,false)
  }
  active=r.take
  renderControls(active.edit)
  $('compare').value=staged?'saved':'raw'
  update()
}
function load(input,selection,options={}){
  pause()
  $('busy').textContent='正在准备表演…'
  request({op:'open',input,selection,...options})
}
function update(){
  box=fit([active.input,active.solved,saved.solved])
  $('before').hidden=$('compare').value==='solo'
  refreshButtons()
  lanes()
  draw()
}
function selectPreview(mode){
  if(busy||staged)return
  staged=session[mode]()
  renderControls(staged.project)
  startPreview()
}
$('undo').onclick=()=>selectPreview('undo')
$('redo').onclick=()=>selectPreview('redo')
$('approve').onclick=()=>{
  session.approve(staged.id)
  saved=active;dirty=true;staged=undefined
  $('compare').value='raw'
  update()
}
$('discard').onclick=()=>{
  session.discard(staged.id);staged=undefined;active=saved
  renderControls(saved.edit)
  $('compare').value='raw'
  update()
}
function lanes(){
  const base=$('lanes')
  base.replaceChildren()
  $('windows').replaceChildren()
  function select(start,end){
    pause()
    first=Math.max(0,start-Math.round(source.fps*.25))
    last=Math.min(source.raw.length-1,end+Math.round(source.fps*.25))
    tick=first
    if(!loop)$('loop').click()
    draw()
  }
  const combos=[['Left','左脚'],['Right','右脚'],['hand','双手'],['rest','坐靠'],['issues','待查']]
  for(const [id,name] of combos){
    const line=document.createElement('div')
    line.className='line'
    const lane=document.createElement('div')
    lane.className='lane'
    line.append(name,lane)
    base.append(line)
    lane.onclick=e=>seek(Math.round(e.offsetX/lane.clientWidth*(source.raw.length-1)))
    function addClip(start,end,style,title){
      const b=btn('',e=>{e.stopPropagation();select(start,end)})
      b.title=title+' · '+start+'–'+end
      b.setAttribute('aria-label',b.title)
      b.className=style
      b.style.left=start/source.raw.length*100+'%'
      b.style.width=(end-start+1)/source.raw.length*100+'%'
      if(style==='hand'){b.style.height='7px';b.style.top=title.startsWith('左')?'1px':'10px'}
      if(style==='back')b.style.height='6px'
      lane.append(b)
    }
    for(const c of active.plan.contacts){
      if((c.kind==='foot'?c.side:c.kind==='hand'?'hand':'rest')!==id)continue
      addClip(c.start,c.end,c.kind,label(c))
      if(c.kind!=='foot'){
        const mark=btn(label(c),()=>select(c.start,c.end))
        const range=document.createElement('span')
        range.textContent=c.start+' – '+c.end
        mark.append(range)
        $('windows').append(mark)
      }
    }
    if(id==='issues'){
      let a
      for(let i=0;i<active.issues.length;i++){
        a??=active.issues[i]
        if(active.issues[i]+1!==active.issues[i+1]){
          addClip(a,active.issues[i],'error','待查');a=undefined
        }
      }
    }
  }
  if(!$('windows').childNodes.length)$('windows').textContent='未识别到坐靠或掌撑'
  $('issues').textContent=!active.edit.enabled?'未求解':active.issues.length?active.issues.length+' 帧待查':'无告警'
  $('issues').classList.toggle('warn',!!active.issues.length)
}
function draw(){
  if(!active)return
  const mode=$('compare').value
  if(mode!=='solo'){
    const left=mode==='saved'?saved.solved:active.input
    painters[0](left[tick],mode==='saved'?saved.bodies:active.bodies,box,view,yaw,zoom)
  }
  painters[1](active.solved[tick],active.bodies,box,view,yaw,zoom)
  const ch=active.channels[tick]
  $('seek').value=tick
  const n=source.raw.length
  $('time').textContent='F '+String(tick).padStart(3,'0')+' / '+(n-1)
  $('cursor').style.left=(tick+.5)*100/n+'%'
  $('leftMute').style.width=first*100/n+'%'
  $('rightMute').style.width=(1-(last+1)/n)*100+'%'
  $('caption').textContent=(tick/source.fps).toFixed(2)+' s    ·    '+first+' – '+last
  const read=(name,v)=>'<div class="metric">'+name+'<strong>'+v+'</strong></div>'
  const gap=k=>ch.soleGaps?mm(ch.soleGaps[k]):'—'
  const contacts=ch.contacts.filter(c=>c.touching)
  const seat=ch.contacts.find(c=>c.kind==='seat')
  $('metrics').innerHTML=read('左鞋底离地',gap('Left'))+read('右鞋底离地',gap('Right'))+
    read('髋垫距座面',seat?mm(seat.gap):'—')+read('就位约束',contacts.length+' / '+ch.contacts.filter(c=>c.weight===1).length)
  const warning=ch.diagnostics[0]
  if(warning)$('caption').textContent='F '+tick+' · '+(warning.part??label(warning))+' '+mm(warning.gap)
}
function pause(){playing=false;cancelAnimationFrame(animation);$('play').textContent='▶';$('play').setAttribute('aria-label','播放')}
function seek(i){pause();tick=clamp(i,0,source.raw.length-1);draw()}
function step(now){
  if(!playing)return
  const count=last-first+1
  const offset=baseFrame-first+Math.floor((now-baseTime)*source.fps*Number($('speed').value)/1000)
  if(offset>=count&&!loop){seek(last);return}
  const next=first+Math.max(0,offset)%count
  if(next!==tick){tick=next;draw()}
  animation=requestAnimationFrame(step)
}
function start(){
  if(tick<first||tick>=last)tick=first
  playing=true
  baseTime=performance.now()
  baseFrame=tick
  $('play').textContent='Ⅱ'
  $('play').setAttribute('aria-label','暂停')
  draw()
  animation=requestAnimationFrame(step)
}
$('play').onclick=()=>playing?pause():start()
$('prev').onclick=()=>seek(tick-1)
$('next').onclick=()=>seek(tick+1)
$('seek').oninput=()=>seek(+$('seek').value)
$('speed').onchange=()=>{baseTime=performance.now();baseFrame=tick}
$('markIn').onclick=()=>{first=tick;last=Math.max(first,last);seek(tick)}
$('markOut').onclick=()=>{last=tick;first=Math.min(first,last);seek(tick)}
$('whole').onclick=()=>{first=0;last=source.raw.length-1;draw()}
$('loop').onclick=()=>{loop=!loop;$('loop').setAttribute('aria-pressed',String(loop))}
$('issues').onclick=()=>{if(active.issues.length)seek(active.issues.find(i=>i>tick)??active.issues[0]);else notify('此处只检查逐帧代理重叠与支撑未到位。帧间擦过和蒙皮需要另行检查。')}
$('compare').onchange=()=>{if(active)update()}
function setView(i,repaint=true){
  view=i;yaw=0
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(i===+b.dataset.view)))
  if(repaint)draw()
}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>setView(+b.dataset.view))
$('resetCam').onclick=()=>{zoom=1;setView(0)}
const screen=$('screen')
let drag
screen.onpointerdown=e=>{drag=e.clientX;screen.setPointerCapture(e.pointerId)}
screen.onpointermove=e=>{
  if(drag==null)return
  yaw+=(e.clientX-drag)*.009;drag=e.clientX;draw()
}
screen.onlostpointercapture=()=>{drag=null}
screen.onwheel=e=>{e.preventDefault();zoom=clamp(zoom*Math.exp(-e.deltaY*.001),.5,3);draw()}
new ResizeObserver(()=>draw()).observe(screen)
document.addEventListener('keydown',e=>{
  if($('modal').open||busy||!active||['INPUT','SELECT'].includes(e.target.tagName))return
  const key={Space:'play',ArrowLeft:'prev',ArrowRight:'next',KeyI:'markIn',KeyO:'markOut'}[e.code]
  if(key){e.preventDefault();$(key).click()}
})
function download(content,extension){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([content],{type:'application/octet-stream'}))
  a.download=source.name.replace(/[^\p{L}\d_-]/gu,'_')+extension
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),20000)
}
$('save').onclick=()=>{download(JSON.stringify(project(source,saved.edit)),'.actor.json');dirty=false;refreshButtons()}
function modal(title,...content){
  pause()
  $('modalTitle').textContent=title
  $('modalBody').replaceChildren(...content)
  $('modal').showModal()
}
$('audit').onclick=()=>{
  pause()
  $('busy').textContent='正在独立复核关节、足底和支撑面…'
  request({op:'audit',edit:active.edit})
}
function showAudit(report){
  const labels={stillNearAtRelease:'松手首帧仍靠近支撑面',boxSweep:'帧间擦入',accelerationChange:'加速度变化',
    speedChange:'速度变化',boneChange:'骨长变化',sourceBoneDrift:'原始骨长变化',bendChange:'弯曲变化',
    hipOffset:'髋部偏移',belowFloor:'低于地面',floatingPlant:'支撑足悬空',footSlip:'足底滑动',
    missedSupport:'支撑未到位',boxOverlap:'穿入支撑面',missingRelease:'缺少松手事件',clearanceMismatch:'间距不一致'}
  const list=document.createElement('div')
  list.className='findings'
  const entries=report.issues
  let start=0
  function more(){
    for(const item of entries.slice(start,start+80)){
      const {type,value,tick}=item
      let text=side(item.side)+(item.joint??item.part??'')+'  '+(labels[type]??type)
      const unit={speedChange:' m/s',accelerationChange:' m/s²',bendChange:' rad'}[type]
      if(Number.isFinite(value))text+='  '+(unit?value.toFixed(2)+unit:mm(value))
      list.append(btn('F '+tick+'   '+text,()=>{$('modal').close();seek(tick)}))
    }
    start+=80
    if(start<entries.length)list.append(btn('更多记录',()=>{list.lastChild.remove();more()}))
  }
  more()
  modal((staged?'预览复核':'当前版本复核')+' · '+entries.length+' 条提示',
    '独立测量关节和几何代理。松手后 3 毫米以内仍提示近距。点击记录定位到作品帧。',list,
    btn('下载复核数据',()=>download(JSON.stringify({edit:active.edit,report}),'.audit.json')))
}
$('deliver').onclick=()=>{
  const send=bvh=>()=>{
    $('modal').close()
    $('busy').textContent='正在打包动作…'
    request({op:'deliver',bvh,edit:saved.edit})
  }
  modal('导出当前版本','导出整段已确认内容。入点、出点只改变循环播放范围。',btn('动作文件 · BVH（米）',send(true)),btn('主线工程 · cine/take@1',send(false)),source.credit)
}
function switchSource(fn){
  if(!dirty){fn();return}
  modal('切换表演','切换后会关闭未保存的修改。',btn('保存当前工程后切换',()=>{$('modal').close();$('save').click();fn()}),
    btn('放弃修改并切换',()=>{$('modal').close();fn()}))
}
$('open').onclick=()=>$('file').click()
$('file').onchange=async()=>{
  const file=$('file').files[0]
  $('file').value=''
  if(!file)return
  if(file.size>64*1024*1024){notify('单份工程或 BVH 不能超过 64 MiB');return}
  try{
    const text=await file.text()
    if(/\.bvh$/i.test(file.name)){
      const unit=document.createElement('select'),rate=document.createElement('select')
      for(const [name,scale] of [['米',1],['厘米',.01],['CMU',.0254/.45]])unit.add(new Option(name,scale))
      for(const f of [30,24,25,48,60,24000/1001])rate.add(new Option(Number(f.toFixed(3))+' fps',f))
      modal('导入 BVH','选择动作单位和作品帧率。需要片场支持的 19 关节骨架。',unit,rate,btn('载入动作',()=>{
        $('modal').close()
        switchSource(()=>load(text,'custom',{op:'bvh',scale:+unit.value,fps:+rate.value,name:file.name.replace(/\.bvh$/i,'')}))
      }))
    }else{
      const input=JSON.parse(text)
      switchSource(()=>load(input,'custom'))
    }
  }catch(error){notify('无法打开文件。'+error.message)}
}
for(const [i,s] of examples.entries())$('preset').add(new Option(s.name,String(i)))
const custom=new Option('导入的工程','custom')
custom.id='custom';custom.hidden=true
$('preset').add(custom)
$('preset').onchange=()=>{
  const value=$('preset').value
  $('preset').value=selection
  if(value!=='custom')switchSource(()=>load(examples[+value],value))
}
window.onbeforeunload=e=>{if(dirty||staged){e.preventDefault();e.returnValue=''}}
load(examples[0],'0')
