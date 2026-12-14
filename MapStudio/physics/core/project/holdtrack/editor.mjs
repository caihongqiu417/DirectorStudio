import {prepareHold} from './index.mjs'
import {sha} from '../pack.mjs'

const $=q=>document.querySelector(q)
const video=$('video'),slider=$('input[type=range]'),rate=$('select'),dialog=$('dialog')
const jobs=JSON.parse($('#jobs').textContent)
const manifest=HOLD_MEDIA
const decode=x=>Uint8Array.from(atob(x),ch=>ch.charCodeAt(0))
const mm=value=>value.toFixed(2)
const setText=(q,value)=>{$(q).textContent=value}
const pressed=(button,active)=>button.setAttribute('aria-pressed',String(active))
let work=null,view='front',busy=false
async function films(job,index,info){
  const seal=manifest[index]
  if(!seal||seal.source!==info.source||seal.token!==info.token||seal.candidate!==job.receipt.candidate||
     seal.duration!==info.duration||seal.fps!==info.fps)throw Error('作品与候选不符')
  const clips={}
  for(const side of ['front','back']){
    const bytes=decode(job.films[side])
    if(!bytes.length||await sha(bytes)!==seal[side])throw Error('机位片段不符')
    clips[side]=new Blob([bytes],{type:'video/mp4'})
  }
  return {front:URL.createObjectURL(clips.front),back:URL.createObjectURL(clips.back)}
}
function releaseFilms(){
  if(!work?.urls)return
  const urls=work.urls
  work.urls=null
  video.pause()
  video.removeAttribute('src')
  video.load()
  for(const url of Object.values(urls))URL.revokeObjectURL(url)
}
function blockFilms(){
  releaseFilms()
  if(dialog.open)dialog.close()
  if(work.status==='preview')work.status=work.hasCopy?'reverted':'source'
  setText('#media','片段损坏或与作品、候选不符，无法确认。')
  setText('#message','请重新打开完整的审片页。')
  update()
}
function ready(){
  return !!work?.urls&&video.currentSrc===work.urls[view]&&video.readyState>=2&&!video.error&&!video.seeking&&
    Math.abs(video.duration*work.info.fps-work.info.duration)<.1
}
function button(parent,label,action){
  const b=document.createElement('button')
  b.textContent=label
  b.onclick=action
  parent.appendChild(b)
  return b
}
function update(){
  const current=work?.status
  const corrected=current==='corrected'
  const canApprove=current==='preview'&&ready()
  $('#approve').disabled=$('#save').disabled=busy||!canApprove
  $('#preview').disabled=busy||corrected||!ready()
  $('#undo').disabled=busy||!corrected
  $('#redo').disabled=busy||work?.hasCopy!==true||corrected
  $('#download').disabled=busy||!work
  for(const b of document.querySelectorAll('#works button,#open,#cancel'))b.disabled=busy
  for(const b of document.querySelectorAll('#front,#back,.controls button,.controls input,#markers button,tbody button')){
    b.disabled=busy||!work?.urls
  }
  if(!work)return
  const text={source:'原版',preview:'预览中，尚未另存',corrected:'持有修正副本',reverted:'已撤销，恢复原版'}
  setText('#state',text[current])
  document.querySelectorAll('#works button').forEach((b,i)=>pressed(b,work.index===i))
}
async function edit(fn){
  if(busy)return
  busy=true
  update()
  try{await fn()}catch(e){
    if(dialog.open)dialog.close()
    setText('#message',e.message)
  }finally{busy=false;update()}
}
function position(tick){
  slider.value=tick
  setText('output','F'+tick+' / '+slider.max)
  for(const row of document.querySelectorAll('tbody tr'))row.classList.toggle('selected',+row.dataset.tick===tick)
}
function seek(tick){
  if(!work?.urls)return
  video.pause()
  const f=Math.max(0,Math.min(+slider.max,tick))
  video.currentTime=(f+.05)/work.info.fps
  position(f)
  update()
}
function camera(side,tick){
  if(!work?.urls)return
  view=side
  for(const k of ['front','back'])pressed($('#'+k),view===k)
  video.pause()
  const url=work.urls[side]
  setText('#media','正在读取已核对的片段')
  video.onloadedmetadata=()=>{
    if(video.currentSrc!==url||work?.urls?.[view]!==url)return
    if(!(Math.abs(video.duration*work.info.fps-work.info.duration)<.1))return blockFilms()
    video.playbackRate=Number(rate.value)
    seek(tick)
  }
  video.src=url
  update()
}
function show(){
  const {index,info}=work
  slider.max=info.duration-1
  setText('#title',info.title)
  setText('#intent',(info.missOnPurpose?'导演设置了故意错过。':'')+'保留交接结果和松手时刻。原速每秒 '+info.fps+' 帧。')
  $('tbody').replaceChildren()
  for(const r of info.rows){
    const row=$('tbody').insertRow()
    row.dataset.tick=r.tick
    button(row.insertCell(),'F'+r.tick,()=>seek(r.tick))
    for(const value of [r.skinBefore,r.observed,r.pad])row.insertCell().textContent=mm(value)
  }
  const first=info.frames[0],last=info.frames.at(-1)
  const peak=info.rows.reduce((a,b)=>Math.hypot(...b.deltaMm)>Math.hypot(...a.deltaMm)?b:a)
  work.peak=peak.tick
  const change='只在 F'+first+' 至 F'+last+' 平移道具，最大移动 '+mm(info.maximumMM)+' 毫米。'
  setText('#moves',change+'演员和手指不变。')
  setText('#summary',info.title+'。'+change+'保留原来的交接意图。')
  $('#markers').replaceChildren()
  for(const [label,tick] of [['开始',0],['最大调整',work.peak],['递交',jobs[index].frame],['松手',jobs[index].release]]){
    if(tick>=0&&tick<info.duration)button($('#markers'),label+' F'+tick,()=>seek(tick))
  }
  setText('#message',work.status==='source'?'先播放原版与候选，再预览改动。':'已重新打开副本，可撤销回原版。')
  setText('#media','正在核对正反机位与作品')
}
async function open(index,existing){
  const job=jobs[index]
  const bytes=decode(job.bytes)
  const files=Object.fromEntries(Object.entries(job.data).map(([k,v])=>[k,decode(v)]))
  const session=await prepareHold(bytes,job.receipt,files)
  const info=session.preview()
  const copy=existing!==undefined
  const current=copy?await session.resume(existing):bytes
  releaseFilms()
  work={index,info,session,current,status:copy?'corrected':'source',hasCopy:copy}
  show()
  try{work.urls=await films(job,index,info)}catch{return blockFilms()}
  camera(view,0)
}
function download(){
  const a=document.createElement('a')
  a.download=jobs[work.index].title+(work.status==='corrected'?' · 持有修正':' · 原版')+'.directorpack'
  a.href=URL.createObjectURL(new Blob([work.current],{type:'application/octet-stream'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
for(const [i,job] of jobs.entries())button($('#works'),job.title,()=>edit(()=>open(i)))
$('#open').onclick=()=>$('#pick').click()
$('#pick').onchange=()=>edit(async()=>{
  const file=$('#pick').files[0]
  $('#pick').value=''
  if(!file)return
  if(file.size<=256*1024*1024){
    const bytes=new Uint8Array(await file.arrayBuffer())
    const signature=await sha(bytes)
    const index=jobs.findIndex(j=>j.receipt.copy===signature)
    if(index>=0)return open(index)
    for(const [i,job] of jobs.entries()){
      if(Math.abs(file.size-decode(job.bytes).length)>1048576)continue
      try{await open(i,bytes);return}catch{}
    }
  }
  throw Error('没有匹配的采样，已保留当前版本。请先在播放器采样。')
})
$('#preview').onclick=()=>{
  if(busy||!ready()||work.status==='corrected')return
  work.status='preview'
  seek(work.peak)
  setText('#message','当前停在最大调整帧。可以换到背面核对。')
  update()
}
$('#approve').onclick=()=>{
  if(busy||!ready()||work.status!=='preview')return
  video.pause();dialog.showModal()
}
$('#cancel').onclick=()=>dialog.close()
$('#save').onclick=()=>edit(async()=>{
  if(!dialog.open||work.status!=='preview'||!ready())return
  const result=await work.session.commit(work.current,{token:work.info.token,confirm:true})
  if(!dialog.open||work.status!=='preview'||!ready())return
  work.current=result.bytes
  work.status='corrected';work.hasCopy=true
  dialog.close()
  setText('#message','已生成新作品包。下载后仍可撤销或重做。')
  download()
})
$('#download').onclick=download
$('#undo').onclick=()=>edit(async()=>{
  work.current=await work.session.undo(work.current)
  work.status='reverted'
  setText('#message','当前版本与原件逐字节一致。')
})
$('#redo').onclick=()=>edit(async()=>{
  work.current=await work.session.redo(work.current)
  work.status='corrected'
  setText('#message','恢复已确认的副本。')
})
for(const k of ['front','back'])$('#'+k).onclick=()=>camera(k,+slider.value)
$('#prev').onclick=()=>seek(+slider.value-1)
$('#next').onclick=()=>seek(+slider.value+1)
slider.oninput=()=>seek(+slider.value)
$('#play').onclick=()=>{if(video.paused)video.play().catch(e=>setText('#message',e.message));else video.pause()}
video.onplay=()=>setText('#play','暂停')
video.onpause=()=>setText('#play','播放')
video.ontimeupdate=()=>{
  if(work?.urls&&video.currentSrc===work.urls[view])position(Math.min(+slider.max,Math.floor(video.currentTime*work.info.fps)))
}
video.oncanplay=video.onseeked=video.onloadeddata=()=>{
  if(ready())setText('#media','正反机位已核对')
  update()
}
video.onseeking=video.onwaiting=update
video.onerror=()=>{if(work?.urls)blockFilms()}
rate.onchange=()=>{video.playbackRate=Number(rate.value)}
$('#loop').onclick=()=>{video.loop=!video.loop;pressed($('#loop'),video.loop)}
edit(()=>open(0))
