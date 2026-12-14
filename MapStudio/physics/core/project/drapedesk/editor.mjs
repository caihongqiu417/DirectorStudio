import {review} from '../../grade/drape/approve.mjs'
const $=id=>document.getElementById(id)
const say=s=>$('status').textContent=s
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('')
const v=$('movie'),dialog=$('confirm'),walk=$('walk'),time=$('timeline')
const views=[...document.querySelectorAll('[data-view]')]
const all=[...document.querySelectorAll('main button, main select, main input')]
let job,jobs,index=0,pending,view='front',address,ok=false,locked=false,rate=1
const updated=()=>job.session.hash!==job.bundle.stamp
function controls(){
  for(const b of all)b.disabled=!ok||locked
  if(!ok||!job)return
  for(const b of [$('take'),$('pack')])b.disabled=locked||!job.accepted
  $('change').textContent=updated()?'撤销修改…':job.accepted?'重做修改…':'确认修改…'
  $('active').textContent=updated()?'当前为校准版':job.accepted?'已撤销 · 当前为原版':'当前为原版 · 未确认'
}
function fail(s){
  ok=false
  v.pause()
  if(dialog.open)dialog.close()
  controls()
  say(s)
}
const tick=()=>Math.max(0,Math.min(job.source.frames.length-1,Math.floor(v.currentTime*job.source.fps+.001)))
function show(t){
  time.value=t
  $('frame').textContent='第 '+t+' / '+time.max+' 帧'
}
function seek(t){
  v.pause()
  t=Math.max(0,Math.min(Number(time.max),t))
  v.currentTime=(t+.1)/job.source.fps
  show(t)
}
function cue(target){
  const {source,bundle,nearest,peak,end}=job
  const distance=bundle.version.options.distance*1000
  const move='沿横杆'+(distance>=0?'正向':'反向')+'移动 '+Math.abs(distance).toFixed(0)+' 毫米'
  $('edit').textContent=move+'。按演员全身形状校准碰撞，保留原有表演。'
  $('measurement').textContent='第 '+nearest.tick+' 帧最近，演员和布面相距 '+nearest.mm.toFixed(2)+' 毫米。全段 '+(source.frames.length-1)+' 个相邻帧区间未检出穿面。'
  $('delta').textContent='扣除挂点移动，同原版相比布面最多变化 '+peak.toFixed(1)+' 毫米，末帧相差 '+end.toFixed(1)+' 毫米。'
  $('peak').onclick=()=>seek(bundle.version.peakFrame)
  $('hit').onclick=()=>seek(bundle.version.hits[0])
  $('near').onclick=()=>seek(nearest.tick)
  for(const b of views)b.setAttribute('aria-pressed',b.dataset.view===view)
  time.max=source.frames.length-1
  ok=false
  controls()
  v.pause()
  if(address)URL.revokeObjectURL(address)
  address=URL.createObjectURL(new Blob([bytes(job.data[view])],{type:'video/mp4'}))
  v.onloadeddata=()=>{
    if(Math.abs(v.duration*source.fps-source.frames.length)>.05)return fail('影片帧段不符，已停止另存。')
    v.playbackRate=rate
    seek(target)
    ok=true
    controls()
    say('走位 '+(index+1)+'　·　'+source.fps+' 帧/秒　·　布面半径 5 毫米。模拟触碰与实际表面间隙分开测量。')
  }
  v.src=address
}
async function start(){
  controls()
  const payload=bytes($('payload').textContent)
  $('payload').remove()
  if(await sha(payload)!==REVIEW_HASH)throw Error('影片、工程或检测记录变化，已停止另存。')
  jobs=JSON.parse(new TextDecoder().decode(payload))
  for(const [i,j] of jobs.entries()){
    j.session=await review(j.source,j.bundle)
    walk.add(new Option('走位 '+(i+1),i))
  }
  job=jobs[0]
  v.onerror=()=>fail('影片解码失败，请在支持 H.264 的本地浏览器打开。')
  v.onplay=()=>$('play').textContent='暂停'
  v.onpause=()=>$('play').textContent='播放'
  v.ontimeupdate=()=>show(tick())
  const frame=(_,m)=>{
    if(!v.paused)show(Math.round(m.mediaTime*job.source.fps))
    v.requestVideoFrameCallback(frame)
  }
  if(v.requestVideoFrameCallback)v.requestVideoFrameCallback(frame)
  walk.onchange=()=>{index=walk.selectedIndex;job=jobs[index];cue(0)}
  for(const b of views)b.onclick=()=>{view=b.dataset.view;cue(tick())}
  $('play').onclick=()=>v.paused?v.play().catch(()=>say('未能播放，请再试一次。')):v.pause()
  $('prev').onclick=()=>seek(tick()-1)
  $('next').onclick=()=>seek(tick()+1)
  time.oninput=()=>seek(+time.value)
  $('slow').onclick=()=>{
    v.playbackRate=rate=rate===1?.5:1
    $('slow').setAttribute('aria-pressed',rate!==1)
  }
  $('loop').onclick=()=>{$('loop').setAttribute('aria-pressed',v.loop=!v.loop)}
  $('change').onclick=()=>{
    if(!ok||locked)return
    v.pause()
    pending=job.session.preview()
    $('question').textContent='走位 '+(index+1)+'　'+({edit:'确认采用右栏？',undo:'撤销并回到左栏？',redo:'重新采用右栏？'})[pending.mode]
    $('detail').textContent=pending.mode==='undo'?'恢复原始布面位置和碰撞设置。':$('edit').textContent
    dialog.showModal()
  }
  dialog.onclose=()=>{if(pending){job.session.discard(pending.id);pending=null}}
  $('cancel').onclick=()=>dialog.close()
  $('yes').onclick=async()=>{
    if(!pending||locked||!ok)return
    locked=true
    controls()
    const edit=pending
    pending=null
    dialog.close()
    try{
      await job.session.confirm(job.session.project,{...edit,confirm:true})
      job.accepted=true
      say(updated()?'已确认右栏。可另存排练工程，或下载播放器实际重开的副本。':'已撤销。现在另存的是原版。已下载的文件保持不变。')
    }catch{fail('预览已过期，请重新打开。')}
    finally{locked=false;controls()}
  }
  const content=pack=>pack?bytes(job.data[updated()?'after':'before']):new TextEncoder().encode(JSON.stringify(job.session.project))
  function save(pack){
    if(!ok||!job.accepted||locked)return
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([content(pack)],{type:'application/octet-stream'}))
    a.download='挂布走位'+(index+1)+(updated()?'-校准':'-原版')+(pack?'.directorpack':'.take.json')
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  $('take').onclick=()=>save(false)
  $('pack').onclick=()=>save(true)
  $('import').onclick=()=>$('open').click()
  $('open').onchange=async e=>{
    const file=e.target.files[0]
    e.target.value=''
    if(!file)return
    locked=true;controls()
    try{
      const expected=content(file.name.endsWith('.directorpack'))
      if(file.size!==expected.length||await sha(await file.arrayBuffer())!==await sha(expected))say('与当前走位或版本不符。未更改工程。')
      else say('文件与当前版本逐字节一致。')
    }catch{say('无法读取文件。未更改工程。')}
    finally{locked=false;controls()}
  }
  cue(0)
}
start().catch(e=>fail(e.message))
