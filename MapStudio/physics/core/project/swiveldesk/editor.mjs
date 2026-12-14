import {sha} from '../pack.mjs'
import {openReview} from '../swivel/review.mjs'

const el=id=>document.getElementById(id)
const buttons=attr=>document.querySelectorAll('button[data-'+attr+']')
const show=(id,text)=>el(id).textContent=text
const toggle=(b,val)=>b.setAttribute('aria-pressed',String(val))
const video=document.querySelector('video'),dialog=el('confirm')
const labels={original:'原作',parent:'退手版',fit:'移肘并缓转',plain:'只移肘'}
const roles=['original','parent','candidate']
const jobs=[]
const decode=s=>{
  const raw=atob(s),bytes=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
  return bytes
}
let job,kind='source',side='front',tick=0,first=0,last=0,rate=1,request,clipURL,revision=0,handle
const status=(message,bad=false)=>{
  show('status',message)
  el('status').classList.toggle('warn',bad)
}
const fail=err=>status(err.message,true)
const label=key=>labels[key==='candidate'?job.mode:key]
const fixed=(x,n=2)=>x.toFixed(n)
const peak=a=>a.reduce((best,x,i)=>Math.abs(x)>Math.abs(a[best])?i:best,0)
const near=()=>kind==='seam'
const fps=()=>job.evidence.report.receipt.fps
const frame=t=>Math.min(last,Math.max(first,t))
function render(t){
  tick=frame(t)
  const {info,evidence:{report,native,alerts}}=job
  el('seek').value=tick
  show('tick','F'+String(tick).padStart(2,'0')+' / '+last)
  show('owner',tick===info.cut?'交接':tick<info.cut?'递出方持有':'接收方持有')
  for(const b of buttons('tick'))b.classList.toggle('on',+b.dataset.tick===tick)
  el('prev').disabled=tick===first
  el('next').disabled=tick===last
  const table=el('values')
  table.replaceChildren()
  const row=(name,a,b)=>{
    const tr=table.insertRow()
    for(const s of [name,a,b])tr.insertCell().textContent=s
  }
  const before=kind==='source'?'source':'parent'
  const a=native.data[before==='source'?'original':'third'],b=native.data.native
  const metric=(name,key,unit='°')=>row(name,...[a,b].map(d=>fixed(d[key][tick])+unit))
  const hand=(roles,name,key)=>row(name,...[job[before][tick],report.rows[tick]]
    .map(d=>fixed(d.hands[report.summary.roles[roles]][key])+' mm'))
  metric('腕弯','bend')
  metric('腕相对前臂转角','wristRelativeStep')
  metric('手腕世界转角','wristWorldStep')
  metric('前臂轴向拧转','forearmWorldTwist')
  metric('肘相对上臂转角','elbowRelativeStep')
  metric('肘移动','elbowStepMm',' mm')
  if(near()){
    const start=(tick-info.first)*4+(side==='front'?0:2)
    const views=job.rows.slice(start,start+2).map(r=>r.view)
    row('袖边相交面',...views.map(v=>v.pairs+' 对'))
    row('交线总长',...views.map(v=>fixed(v.totalMm)+' mm'))
    row('本机位可见约',...views.map(v=>fixed(v.visibleMm)+' mm'))
  }else{
    hand('giver','掌垫到物件','padMm')
    hand('giver','最近表面到物件','skinMm')
    hand('receiver','接收方掌垫','padMm')
    hand('receiver','接收方最近表面','skinMm')
  }
  const additions=alerts.filter(v=>v.tick===tick).flatMap(v=>v.added).reduce((n,v)=>n+v.count,0)
  const notes=alerts.length?'部分材质增交于 '+[...new Set(alerts.map(v=>'F'+v.tick))].join('、')+'。':'本段未检出材质交叉对数增加。'
  show('alert',additions?'与退手版比，此帧腕肘缝部分材质多 '+additions+' 对相交面。近景单列袖边与手套。':
    '腕缝仍有交叠。'+notes+'与退手版比，手部顶点最多移动 '+fixed(info.skin)+' 毫米。')
}
function update(){
  const s=job.state
  show('current','当前 · '+label(s.selected))
  for(const b of buttons('do')){
    const op=b.dataset.do
    b.disabled=op==='undo'?!s.canUndo:op==='redo'?!s.canRedo:s.selected===op
  }
}
function seek(t){
  video.pause()
  render(t)
  video.currentTime=(tick-first+.25)/fps()
}
function change(next,view=kind,angle=side){
  video.pause()
  if(handle!==undefined)video.cancelVideoFrameCallback(handle)
  const n=++revision
  job=next;kind=view;side=angle
  const {info,evidence:{native}}=job
  first=near()?info.first:0
  last=near()?info.last:info.frames-1
  const t=tick<first||tick>last?info.cut:tick
  el('seek').min=first
  el('seek').max=last
  for(const [key,value] of Object.entries({i:job.i,mode:job.mode,kind,side})){
    for(const b of buttons(key))toggle(b,b.dataset[key]===String(value))
  }
  show('left',kind==='source'?'原作':'退手版')
  show('right',labels[job.mode])
  show('range','F'+first+' – '+last+'  /  '+(side==='front'?'正面':'反面'))
  show('caption',near()?'左栏第三版是退手版。只显示实采前臂、手和物件。红线可见，蓝线被遮挡。交线长度无法换算为穿入深度。':
    '左右同帧。腕弯取肘到腕和腕到中指根的夹角。转角与位移和上一帧比较。掌垫与最近表面分开量，未验证握力。')
  el('jumps').replaceChildren()
  const data=native.data.native
  const landmarks=new Map([[info.cut,'交接'],[peak(data.forearmWorldTwist),'拧转'],[peak(data.elbowRelativeStep),'伸肘']])
  if(near())landmarks.set(job.focus,'袖边')
  for(const [index,name] of [...landmarks].sort((a,b)=>a[0]-b[0])){
    if(index<first||index>last)continue
    const button=document.createElement('button')
    button.textContent=name+' F'+index
    button.dataset.tick=index
    button.onclick=()=>seek(index)
    el('jumps').append(button)
  }
  update()
  render(t)
  status('先对照，再选择另存。原文件保持不变。')
  el('work').inert=true
  video.onloadedmetadata=()=>{
    if(n!==revision)return
    if(Math.abs(video.duration*fps()-(last-first+1))>.08)throw Error('片长不匹配')
    video.playbackRate=rate
    seek(t)
  }
  video.onseeked=()=>{
    if(n===revision&&video.paused&&!video.seeking){
      render(first+Math.floor(video.currentTime*fps()))
      el('work').inert=false
    }
  }
  const poll=(_,m)=>{
    if(n!==revision)return
    if(!video.paused&&!video.seeking)render(first+Math.round(m.mediaTime*fps()))
    handle=video.requestVideoFrameCallback(poll)
  }
  if(clipURL)URL.revokeObjectURL(clipURL)
  clipURL=URL.createObjectURL(new Blob([decode(job.clips[kind][side])],{type:'video/mp4'}))
  video.src=clipURL
  handle=video.requestVideoFrameCallback(poll)
}

video.onplay=()=>show('play','暂停')
video.onpause=()=>show('play','播放')
video.onended=()=>render(last)
video.onerror=()=>status('影片解码失败，请用支持 H.264 的浏览器打开。',true)
el('play').onclick=()=>{
  if(video.paused){
    if(tick===last)video.currentTime=0
    video.play().catch(fail)
  }else video.pause()
}
el('prev').onclick=()=>seek(tick-1)
el('next').onclick=()=>seek(tick+1)
el('seek').oninput=e=>seek(+e.target.value)
el('loop').onclick=()=>toggle(el('loop'),video.loop=!video.loop)
el('speed').onclick=()=>{
  video.playbackRate=rate=rate===1?.5:1
  show('speed',rate===1?'原速':'半速')
  toggle(el('speed'),rate!==1)
}
document.addEventListener('keydown',e=>{
  if(dialog.open||el('work').inert||e.ctrlKey||e.metaKey||e.altKey)return
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault()
    seek(tick+(e.key==='ArrowLeft'?-1:1))
  }else if(e.code==='Space'&&e.target===document.body){
    e.preventDefault()
    el('play').click()
  }
})
const choose=(i,mode)=>change(jobs.find(j=>j.mode===mode&&j.i===i))
for(const b of buttons('mode'))b.onclick=()=>choose(job.i,b.dataset.mode)
for(const b of buttons('kind'))b.onclick=()=>change(job,b.dataset.kind)
for(const b of buttons('side'))b.onclick=()=>change(job,kind,b.dataset.side)
for(const b of buttons('do'))b.onclick=()=>{
  video.pause()
  try{
    request=job.state.preview(b.dataset.do)
    const op={undo:'撤销',redo:'重做'}[request.action]||'另存'
    const name=label(roles[request.index])
    show('title',op+' · '+job.title+' · '+name)
    show('details','从“'+label(job.state.selected)+'”切换到“'+name+'”。确认后下载一份可编辑工程，原文件保留。'+
      (request.index===2?'腕缝仍有交叠，旧播放器需要支持 EX2 轨道。':''))
    dialog.showModal()
  }catch(e){fail(e)}
}
function cancel(){
  if(request)job.state.cancel(request.token)
  request=null
  dialog.close()
  status('已取消。当前版本未变。')
}
dialog.oncancel=e=>{e.preventDefault();cancel()}
el('cancel').onclick=cancel
el('save').onclick=()=>{
  try{
    const s=job.state,bytes=s.commit(s.current,{...request,confirm:true})
    request=null
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))
    const a=document.createElement('a')
    a.href=url
    a.download=job.title+'-'+label(s.selected)+'-'+job.seal[s.selected].slice(0,8)+'.directorpack'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
    update()
    status('已请求下载。可重开副本核对，原作保留。')
  }catch(e){fail(e)}
  dialog.close()
}
el('file').onchange=async e=>{
  const file=e.target.files[0]
  e.target.value=''
  if(!file)return
  video.pause()
  const active=job,n=revision
  try{
    if(!roles.some(k=>active.input[k].length===file.size))throw Error('文件大小与当前方案不符。')
    const bytes=new Uint8Array(await file.arrayBuffer())
    if(n!==revision||request)return
    active.state.reopen(bytes)
    update()
    status('重开成功。当前方案从这份副本恢复。')
  }catch(err){fail(err)}
}
async function start(){
  const bytes=decode(el('data').textContent)
  el('data').remove()
  if(await sha(bytes)!==REVIEW_HASH)throw Error('审片资料已改变')
  const works=new Set()
  for(const j of JSON.parse(new TextDecoder().decode(bytes))){
    const input={evidence:j.evidence}
    for(const k of roles)input[k]=decode(j.packs[k])
    const state=await openReview(input,j.seal)
    jobs.push({...j,state,input,info:state.info})
    if(works.has(j.i))continue
    works.add(j.i)
    const b=document.createElement('button')
    b.dataset.i=j.i
    b.textContent=j.title
    b.onclick=()=>choose(j.i,job.mode)
    el('works').append(b)
  }
  tick=jobs[0].info.cut
  change(jobs[0])
}
start().catch(fail)
