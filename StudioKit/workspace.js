import {createProject,readProject,writeProject,moduleIds} from './project.mjs'
const $=s=>document.querySelector(s)
const all=s=>Array.from(document.querySelectorAll(s))
const labels={map:'地图编辑',npc:'NPC 沙盒',physics:'场景物理',skill:'技能编辑',timeline:'镜头物理'}
const items={map:'造境　·　地形与建筑',npc:'月桥　·　对白与走位',physics:'布帘、绳索与镜头物理',skill:'星织　·　连招与演出'}
const deck=$('#deck')
const title=$('.title span')
const confirm=$('#confirm')
const message=$('#message')
const ids=[...moduleIds,'timeline']
const moduleOf=id=>id==='timeline'?'physics':id
let current='home',project=createProject(),frames=new Map(),busy=false,timer,changed=false
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const icon=id=>'<svg><use href="#i-'+id+'"/></svg>'
for(const id of moduleIds){
  const name=labels[id]
  $('nav').insertAdjacentHTML('beforeend','<button data-page="'+id+'">'+icon(id)+name+'</button>')
  $('#cards').insertAdjacentHTML('beforeend','<button class="card" data-page="'+id+'"><img alt="" src="/media/'+id+'.webp"><strong>'+icon(id)+name+'<em>↗</em></strong><small>'+items[id]+'</small></button>')
}
function toast(text,error=false){
  clearTimeout(timer)
  message.className=error?'error':''
  message.textContent=text
  message.hidden=false
  timer=setTimeout(()=>message.hidden=true,error?6500:2600)
}
function setStatus(text){$('#state').textContent=text}
function run(fn){
  if(busy)return
  busy=true
  deck.inert=true
  message.hidden=true
  const before=$('#state').textContent
  return Promise.resolve().then(fn).catch(e=>{
    setStatus(before)
    toast(e.message||String(e),true)
  }).finally(()=>{
    busy=false
    deck.inert=false
  })
}
function info(){
  title.textContent=project.title
  document.title=project.title+' · 导演片场'
  $('#rate').textContent=project.fps+' fps'
}
function activate(id){
  current=id
  const active=moduleOf(id)
  for(const [name,frame] of frames){
    if(name!==id&&frame.classList.contains('active'))
      frame.contentWindow.postMessage('director-hide',location.origin)
    frame.classList.toggle('active',name===id)
  }
  $('#home').hidden=id!=='home'
  $('#modes').hidden=active!=='physics'
  all('#modes button').forEach(b=>b.setAttribute('aria-pressed',String(id===b.dataset.id)))
  for(const b of all('nav button')){
    if(b.dataset.page===active)b.setAttribute('aria-current','page')
    else b.removeAttribute('aria-current')
  }
  $('#scene').textContent=labels[id]||'四模块工作台'
  info()
  if(frames.has(id))frames.get(id).contentWindow.focus()
}
function mark(){
  changed=true
  if(!busy)setStatus('编辑中')
}
async function load(id,content){
  const frame=document.createElement('iframe')
  frame.title=labels[id]
  frame.dataset.id=id
  if(moduleOf(id)==='physics')frame.dataset.physics=''
  frame.src='/studio/'+id+'/'
  deck.append(frame)
  try{
    const limit=Date.now()+90000
    while(!frame.contentWindow.directorEditor){
      if(Date.now()>limit)throw Error('工作台加载超时')
      await sleep(50)
    }
    const editor=frame.contentWindow.directorEditor
    if(content!=null)await editor.open(content)
    const doc=frame.contentDocument
    for(const e of ['input','change','pointerdown','keydown'])doc.addEventListener(e,ev=>{
      if(ev.isTrusted&&ev.key!=='Control'&&ev.key!=='F5')mark()
    },true)
    frame.contentWindow.addEventListener('keydown',ev=>{
      if(ev.key==='F5'){ev.preventDefault();if(!ev.repeat)run(play)}
    },true)
    return frame
  }catch(e){
    frame.remove()
    throw new Error(labels[id]+' · '+e.message)
  }
}
function bytes(source,id){return id==='timeline'?source.timeline:source.modules[id]}
async function switchTo(id){
  if(id!=='home'&&!frames.has(id)){
    const before=$('#state').textContent
    setStatus('打开'+labels[id]+'…')
    frames.set(id,await load(id,bytes(project,id)))
    setStatus(before)
  }
  activate(id)
}
function ask(heading,text,action='确认'){
  $('#confirm h2').textContent=heading
  const content=$('.detail')
  content.replaceChildren()
  if(typeof text==='string')content.textContent=text
  else content.append(text)
  $('#confirm .primary').textContent=action
  confirm.returnValue=''
  confirm.showModal()
  return new Promise(done=>confirm.addEventListener('close',()=>done(confirm.returnValue==='apply'),{once:true}))
}
async function replace(next,quick=false){
  const names=ids.filter(id=>bytes(next,id)).map(id=>labels[id])
  const detail='工程名　'+next.title+'\n帧率　　'+next.fps+' fps\n包含　　'+(names.join('、')||'空白工作台')+
    '\n\n确认后替换当前工程。'+(changed?'当前工作台有操作记录，建议先取消并保存。':'未保存的修改会丢失。')
  if(!(quick&&!changed&&frames.size===0)&&!await ask('打开工程',detail,'确认打开'))return false
  for(const [id,frame] of frames){
    const state=frame.contentWindow.directorEditor.status?.()
    if(state?.busy||state?.pending){activate(id);throw Error('请先完成'+labels[id]+'中的任务或预览。')}
    if(!state){
      try{await frame.contentWindow.directorEditor.save()}
      catch(e){activate(id);throw Error(labels[id]+' · '+e.message)}
    }
  }
  // Stage all affected workbenches before replacing the live document.
  const candidate=new Map()
  const target=next.active
  const previous=$('#state').textContent
  try{
    for(const id of [target,...ids.filter(k=>k!==target&&bytes(next,k)&&!quick)]){
      setStatus('正在读取 '+labels[id]+'…')
      candidate.set(id,await load(id,bytes(next,id)))
    }
  }catch(e){
    for(const frame of candidate.values())frame.remove()
    setStatus(previous)
    throw e
  }
  for(const frame of frames.values())frame.remove()
  frames=candidate
  project=next
  activate(target)
  changed=false
  setStatus('已打开 '+next.title)
  return true
}
async function collect(){
  const modules={...project.modules}
  let timeline=project.timeline
  for(const [id,frame] of frames){
    setStatus('正在保存 '+labels[id]+'…')
    let file
    try{file=await frame.contentWindow.directorEditor.save()}
    catch(e){activate(id);throw Error(labels[id]+' · '+e.message)}
    if(id==='timeline')timeline=file
    else modules[id]=file
  }
  return createProject({...project,modules,timeline,active:current==='home'?project.active:moduleOf(current)})
}
async function save(){
  const next=await collect()
  const data=writeProject(next)
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}))
  a.download=project.title.replace(/[\\/:*?"<>|]/g,'_')+'.directorproject'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  project=next
  changed=false
  setStatus('已导出 '+a.download)
  toast('工程已打包　'+(data.length/1048576).toFixed(2)+' MB')
}
async function example(){
  const modules={}
  await Promise.all(moduleIds.map(async id=>{
    const response=await fetch('/demo/'+id)
    if(!response.ok)throw Error('无法加载 '+labels[id]+' 示例')
    modules[id]=new Uint8Array(await response.arrayBuffer())
  }))
  return createProject({title:'山路来信',modules})
}
async function demo(){
  await replace(await example())
}
let game=null
async function play(request='current'){
  if(game)return
  const loading=$('#loading')
  const showLoading=()=>{loading.hidden=false}
  let resume=current
  try{
    if(!frames.size&&!changed)showLoading()
    if(request==='file'){
      const file=await fetch('/game.directorproject')
      if(!file.ok)throw Error('启动工程不可用')
      const next=readProject(new Uint8Array(await file.arrayBuffer()))
      if(!await replace({...next,active:'map'},true))return
      resume='map'
    }else if(request==='example'||(!frames.size&&!changed&&!project.modules.map)){
      if(!await replace(await example(),true))return
      resume='map'
    }
    showLoading()
    const snapshot=await collect()
    const missing=moduleIds.filter(k=>k!=='map'&&!snapshot.modules[k])
    if(missing.length){
      const defaults=await example()
      for(const id of missing)snapshot.modules[id]=defaults.modules[id]
    }
    if(!frames.has('map'))frames.set('map',await load('map',snapshot.modules.map))
    activate('map')
    const mapFrame=frames.get('map')
    const stage=mapFrame.contentWindow.directorEditor.stage()
    const {start}=await import('./player.js')
    const leave=async(target,problem)=>{
      if(!game)return
      game.dispose()
      game=null
      document.body.classList.remove('playing')
      $('#game').hidden=true
      setStatus(changed?'编辑中':'就绪')
      activate(resume)
      if(target){
        if(!frames.has(target)&&!project.modules[target]&&missing.includes(target)){
          await run(async()=>{
            if(!await ask('使用示例素材','这个工作台尚未加入工程。打开试玩中使用的示例继续编辑？','打开示例'))return
            frames.set(target,await load(target,snapshot.modules[target]))
            changed=true;activate(target)
          })
        }else await run(()=>switchTo(target))
      }
      if(problem)toast(problem,true)
    }
    document.body.classList.add('playing')
    const saveEnvironment=config=>{
      project=createProject({...project,environment:new TextEncoder().encode(JSON.stringify(config))})
      mark()
      toast('环境规则已采用，返回创作后保存工程')
    }
    try{game=await start(stage,snapshot,leave,missing.map(id=>labels[id]),saveEnvironment)}
    catch(error){document.body.classList.remove('playing');activate(resume);throw error}
    $('#game').hidden=false
    $('#game').focus()
    setStatus('试玩中')
  }finally{loading.hidden=true}
}
async function rename(){
  const edit=document.createElement('div')
  edit.innerHTML='<label>工程名称<input name="title" required maxlength="96"></label><label>工程帧率（fps）<input name="rate" type="number" min="1" max="240" step="any" required></label><small>各模块保留素材自身的采样率，工程帧率供宿主时间线使用。</small>'
  const [name,fps]=edit.querySelectorAll('input')
  name.value=project.title
  fps.value=project.fps
  if(await ask('工程设置',edit,'应用')){
    project=createProject({...project,title:name.value,fps:Number(fps.value)})
    info();changed=true;setStatus('设置已更新')
  }
}
function film(){
  $('#cinema').showModal()
  $('video').play().catch(()=>{})
}
$('#cinema').onclose=()=>$('video').pause()
$('#dismiss').onclick=()=>$('#cinema').close()
$('#watch').onclick=$('#film').onclick=film
$('#demo').onclick=$('#load-demo').onclick=()=>run(demo)
$('#fresh').onclick=()=>run(()=>replace(createProject()))
$('#rename').onclick=()=>run(rename)
$('#open').onclick=()=>$('#file').click()
$('#file').onchange=event=>{
  const file=event.target.files[0]
  event.target.value=''
  if(file)run(async()=>{
    if(file.size>512*1024*1024+8204)throw Error('工程大于 512 MiB')
    await replace(readProject(new Uint8Array(await file.arrayBuffer())))
  })
}
$('#save').onclick=()=>run(save)
$('#playNow').onclick=()=>run(play)
$('#adventure').onclick=()=>run(()=>play('example'))
$('#menu').onclick=()=>$('#menu').hidePopover()
$('#overview').onclick=()=>run(()=>switchTo('home'))
all('[data-page]').forEach(b=>b.onclick=()=>run(()=>switchTo(b.dataset.page)))
all('#modes button').forEach(b=>b.onclick=()=>run(()=>switchTo(b.dataset.id)))
window.addEventListener('keydown',e=>{
  if(e.key==='F5'){e.preventDefault();if(!e.repeat&&!game&&!document.querySelector('dialog[open]'))run(play)}
  if(game)return
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();run(save)}
})
window.addEventListener('message',e=>{
  if(e.origin===location.origin&&e.source===frames.get(current)?.contentWindow&&e.data==='director-save')run(save)
})
window.addEventListener('beforeunload',e=>{if(changed){e.preventDefault();e.returnValue=true}})
activate('home')
setStatus('就绪')
const mode=new URLSearchParams(location.search)
if(mode.has('play'))run(()=>play(mode.get('play')==='file'?'file':'example'))
