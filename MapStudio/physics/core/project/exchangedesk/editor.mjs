import {sha} from '../pack.mjs'
import {prepareReview} from '../exchange/review.mjs'

const by=id=>document.getElementById(id)
const show=(id,s)=>by(id).textContent=s
const toggle=(id,v)=>by(id).setAttribute('aria-pressed',String(v))
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const clip=by('clip'),dialog=by('confirm')
const mark=(message,bad=false)=>{
  show('status',message)
  by('status').classList.toggle('warn',bad)
}
const fail=e=>mark(e.message,true)
const button=(parent,label,action)=>{
  const b=document.createElement('button')
  b.textContent=label
  b.onclick=action
  by(parent).append(b)
  return b
}
const crosses=row=>Object.values(row.hits).reduce((s,x)=>s+x.cross,0)
const fmt=x=>x.toFixed(2)
const jobs=[],works=new Map(),variants=new Map()
const labels={third:'避让并退手',second:'双臂避让'}
let job,tick=0,view='front',generation=0,token=null,rate=1,watch=0,fileRead=0
function draw(t){
  tick=Math.max(0,Math.min(job.info.frames-1,t))
  const {report,baseline,info,releaseInfo}=job
  const {giver,receiver}=report.summary.roles
  const row=report.rows[tick],cut=info.cut
  by('seek').value=tick
  show('tick','F'+String(tick).padStart(2,'0')+' / '+(info.frames-1))
  show('owner',tick===cut?'交接 · 换手':tick<cut?'递出者持有':'接收者持有')
  by('track').querySelector('.here')?.classList.remove('here')
  by('track').children[tick].classList.add('here')
  const body=by('values')
  body.replaceChildren()
  const line=(name,get)=>{
    const tr=body.insertRow()
    for(const v of [name,get(baseline.rows[tick]),get(row)])tr.insertCell().textContent=v
  }
  line('相交面片对',crosses)
  line('递手到物件',x=>fmt(x.hands[giver].skinMm))
  line('接手到物件',x=>fmt(x.hands[receiver].skinMm))
  line('接手掌垫到物件',x=>fmt(x.hands[receiver].padMm))
  line('递手折腕角',x=>fmt(x.hands[giver].bendDeg))
  line('递手单帧转角',x=>fmt(x.hands[giver].relativeDeg))
  line('递手肘移动',x=>fmt(x.hands[giver].elbowStepMm))
  const approach=releaseInfo?.approach.includes(tick)
  const sub=releaseInfo?.between.find(v=>Math.floor(v.t)===tick)
  let note='间距按可见手部网格计算。手套靠近不能证明手指已握紧，袖口未单独采集。'
  if(approach)note='退手调整前这一帧仅离开 '+fmt(releaseInfo.prev[tick])+' 毫米。'
  if(sub)note+=(approach?' ':'' )+' 帧间估算 F'+sub.t+' 仍靠近至 '+fmt(sub.mm)+' 毫米。'
  if(tick===cut)note='最近的是手套。递出与接收两手的指部皮肤距物件分别为 '+job.skin.map(fmt).join('、')+' 毫米，递出者仍有明显折腕。'
  show('note',note)
}
function jump(t){
  clip.pause()
  draw(t)
  clip.currentTime=(tick+.12)/job.fps
}
function step(delta){jump(tick+delta)}
function update(){
  const {active,accepted}=job.state
  show('apply',active?'撤销并另存原作':accepted?'重做并另存试拍':'预览并另存试拍')
  show('current',active?'当前为试拍副本':'当前为原作')
}
function loadClip(which,t){
  const id=++generation
  clip.pause()
  if(watch)clip.cancelVideoFrameCallback(watch)
  view=which
  for(const v of ['front','reverse'])toggle(v,view===v)
  clip.onloadedmetadata=()=>{
    if(generation!==id)return
    if(Math.abs(clip.duration*job.fps-job.info.frames)>.1){
      by('work').inert=true
      return mark('影片帧数与工程不一致。',true)
    }
    clip.playbackRate=rate
    jump(t)
    by('work').inert=false
  }
  clip.onerror=()=>{by('work').inert=true;mark('影片解码失败。请用支持 MP4 的浏览器打开。',true)}
  by('work').inert=true
  clip.src=job.urls[view]
}
function select(item,keep=false){
  fileRead++
  job=item
  const {info,report,baseline,releaseInfo}=job
  for(const [key,b] of works)b.setAttribute('aria-pressed',String(job.seal.original===key))
  for(const [key,b] of variants)b.setAttribute('aria-pressed',String(job.selection===key))
  by('seek').max=info.frames-1
  show('fps',job.fps+' 帧 / 秒')
  const hits=baseline.rows.filter(crosses)
  show('score',hits.length+' → '+report.rows.filter(crosses).length+' 帧')
  show('summary','四只手和道具共十组，'+info.frames+' 帧及相邻帧直线插值未检出相交。换手后道具移动 '+fmt(info.travel)+' 毫米，握持位置最多漂移 '+fmt(info.lock)+' 毫米。')
  const near=releaseInfo?.between.map(v=>'F'+v.t).join('、')
  show('detail',near?'退手后 '+near+' 仍会短暂靠近。第 '+info.cut+' 帧未改。':'退手后仍会短暂靠近，请逐帧检查。')
  const strip=by('track')
  strip.replaceChildren()
  strip.style.gridTemplateColumns='repeat('+info.frames+',1fr)'
  for(const row of baseline.rows){
    const b=document.createElement('i')
    b.className=row.tick===info.cut?'cut':crosses(row)?'bad':''
    b.title='F'+row.tick
    b.onclick=()=>jump(row.tick)
    strip.append(b)
  }
  by('jumps').replaceChildren()
  const peak=rows=>rows.reduce((a,b)=>crosses(a)>crosses(b)?a:b).tick
  const groups=hits.filter((r,i)=>!i||hits[i-1].tick!==r.tick-1).map(r=>r.tick)
  const jumps=new Set([0,...groups,hits[0]?.tick,peak(baseline.rows),info.cut,...releaseInfo?.approach??[],
    ...(releaseInfo?.between??[]).map(v=>Math.floor(v.t)),hits.at(-1)?.tick])
  for(const t of [...jumps].filter(Number.isInteger).sort((a,b)=>a-b)){
    const b=button('jumps',t===info.cut?'换手 F'+t:'F'+t,()=>jump(t))
    b.dataset.tick=t
  }
  update()
  mark('每个方案可单独另存和撤销。修正需要配套测试播放器。')
  loadClip(view,keep?tick:0)
}
function play(){
  if(clip.paused){
    if(clip.ended||tick===job.info.frames-1)clip.currentTime=0
    clip.play().catch(fail)
  }else clip.pause()
}
clip.onplaying=()=>{
  show('play','暂停')
  const id=generation
  if(watch)clip.cancelVideoFrameCallback(watch)
  const sync=(_,m)=>{
    if(id!==generation||clip.paused)return
    draw(Math.round(m.mediaTime*job.fps))
    watch=clip.requestVideoFrameCallback(sync)
  }
  watch=clip.requestVideoFrameCallback(sync)
}
clip.onpause=()=>show('play','播放')
clip.onended=()=>draw(job.info.frames-1)
by('play').onclick=play
by('prev').onclick=()=>step(-1)
by('next').onclick=()=>step(1)
by('seek').oninput=e=>jump(+e.target.value)
by('speed').onclick=()=>{rate=rate===1?.5:1;clip.playbackRate=rate;toggle('speed',rate===.5)}
by('loop').onclick=()=>{clip.loop=!clip.loop;toggle('loop',clip.loop)}
for(const v of ['front','reverse'])by(v).onclick=()=>loadClip(v,tick)
document.addEventListener('keydown',e=>{
  if(!job||by('work').inert||dialog.open||e.altKey||e.ctrlKey||e.metaKey)return
  if(e.target.tagName==='LABEL'&&['Enter',' '].includes(e.key)){e.preventDefault();by('source').click();return}
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
    e.preventDefault();step(e.key==='ArrowRight'?1:-1)
  }else if(e.key===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();play()}
})
by('apply').onclick=()=>{
  fileRead++
  clip.pause()
  token=job.state.preview()
  const undo=token.mode==='undo'
  show('question',job.label+' · '+labels[job.selection]+(undo?' · 还原原作':' · 另存试拍'))
  show('explain',undo?'将下载原作的完整副本。已下载的试拍会保留。':
    '仅增加一条双臂修正轨，共 '+job.info.changed.length+' 帧。交接时刻、原走位和道具轨迹保留。下载后可重开核对，也可撤销。')
  dialog.showModal()
}
function cancel(){
  job.state.cancel(token.token)
  token=null
  dialog.close()
  mark('已取消，未更改当前作品。')
}
by('cancel').onclick=cancel
dialog.oncancel=e=>{e.preventDefault();cancel()}
by('save').onclick=()=>{
  try{
    const bytes=job.state.commit(job.state.current,{...token,confirm:true})
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))
    a.download=job.label+(job.state.active?'_'+labels[job.selection]:'_还原原作')+'.directorpack'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    token=null
    dialog.close()
    update()
    mark('已请求下载独立副本。可选中下载文件重新打开，核对版本。')
  }catch(e){fail(e)}
}
by('source').onchange=async e=>{
  const file=e.target.files[0]
  e.target.value=''
  if(!file)return
  clip.pause()
  const serial=++fileRead
  try{
    const scoped=jobs.filter(j=>j.seal.original===job.seal.original)
    if(!scoped.some(j=>[j.input.original.length,j.input.candidate.length].includes(file.size)))throw Error('请选择当前作品的原文件或已确认副本。')
    const bytes=new Uint8Array(await file.arrayBuffer())
    if(serial!==fileRead)return
    const sum=await sha(bytes)
    if(serial!==fileRead)return
    const selected=scoped.find(j=>j.seal.candidate===sum)??job
    selected.state.reopen(bytes)
    if(selected!==job)select(selected,true)
    update()
    mark('已逐字节核对，重开成功。')
  }catch(e){if(serial===fileRead)fail(e)}
}
async function open(){
  const payload=decode(by('data').textContent)
  by('data').remove()
  if(await sha(payload)!==REVIEW_HASH)throw Error('原作、审片记录或影片已改变，无法打开。')
  for(const item of JSON.parse(new TextDecoder().decode(payload))){
    const {label,selection,seal,evidence,baseline,releaseInfo,skin}=item
    const input={original:decode(item.original),candidate:decode(item.candidate),evidence}
    const state=await prepareReview(input,seal)
    const urls=Object.fromEntries(['front','reverse'].map(v=>[v,URL.createObjectURL(new Blob([decode(item[v])],{type:'video/mp4'}))]))
    const j={label,selection,seal,skin,baseline,releaseInfo,input,report:evidence.report,state,info:state.info,urls,fps:baseline.receipt.fps}
    if(!works.has(seal.original))works.set(seal.original,button('works',label,()=>
      select(jobs.find(x=>x.seal.original===seal.original&&x.selection===job.selection))))
    if(!variants.has(selection))variants.set(selection,button('variants',labels[selection],()=>
      select(jobs.find(x=>x.seal.original===job.seal.original&&x.selection===selection),true)))
    jobs.push(j)
  }
  if(jobs.length!==works.size*variants.size)throw Error('缺少对应版本。')
  select(jobs[0])
}
open().catch(fail)
