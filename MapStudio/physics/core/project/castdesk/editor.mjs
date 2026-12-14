import {review,digest} from './session.mjs'
const get=id=>document.getElementById(id)
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const text=(id,value)=>get(id).textContent=value
const press=(id,on)=>get(id).setAttribute('aria-pressed',String(on))
const video=get('film'),time=get('time')
let current,jobs,side='front',pending=false
const tick=()=>Math.min(current.timing.frames-1,Math.floor(video.currentTime*current.timing.fps+.0001))
function show(){
  time.value=tick()
  text('tick','F'+tick()+' / '+time.max)
  text('play',video.paused?'播放':'暂停')
}
function seek(frame){
  video.pause()
  const n=Math.min(+time.max,Math.max(0,frame))
  video.currentTime=(n+.01)/current.timing.fps
  show()
}
function view(name,frame){
  video.pause()
  side=name
  for(const id of ['front','reverse'])press(id,side===id)
  const url=URL.createObjectURL(new Blob([decode(current.clips[side])],{type:'video/mp4'}))
  const old=video.src
  video.src=url
  if(old)URL.revokeObjectURL(old)
  video.playbackRate=1
  press('speed',false)
  video.onloadedmetadata=()=>seek(frame)
}
function table(id,entries){
  const rows=entries.map(values=>{
    const tr=document.createElement('tr')
    for(const v of values){
      const cell=document.createElement('td')
      cell.textContent=v
      tr.append(cell)
    }
    return tr
  })
  get(id).replaceChildren(...rows)
}
function status(){
  const {stage}=current.session.snapshot()
  const states={source:['当前保留原作',['preview']],preview:['待确认，尚未写入',['cancel','confirm']],
    edited:['当前为试排版',['undo','save']],undone:['已恢复原作',['redo','save']]}
  text('state',states[stage][0])
  text('save',stage==='undone'?'另存原作':'另存试排')
  for(const el of get('buttons').children){
    el.hidden=!states[stage][1].includes(el.id)
    el.disabled=pending
  }
  for(const el of get('works').children){
    el.disabled=pending
    press(el.id,el.id==='work'+current.index)
  }
}
function select(job){
  if(pending)return
  if(current?.session.snapshot().stage==='preview')current.session.cancel()
  current=job
  const {before,after,timing,mode}=job
  text('name',mode==='free'?'只调整空手退让':'补上两侧握面方向')
  text('timing',timing.frames+' 帧　·　每秒 '+timing.fps+' 帧　·　第 '+timing.cut+' 帧交接')
  text('risk',mode==='free'?'交接时手腕仍严重弯折。帧间穿插已消除，姿势仍需修正。':
    '退手时出现腕部跳动，仍有穿插，手腕也更弯。保留此版供排查。')
  const compare=(label,fn)=>[label,fn(before),fn(after)]
  table('all',[compare('相交帧数',r=>r.frames.length),compare('相交区间数',r=>r.intervals.length),
    compare('帧间未决面片对',r=>r.unresolved),
    compare('腕点单帧最大位移',r=>r.wrist.step.value.toFixed(1)+' mm'),
    compare('相对前臂最大转角',r=>r.wrist.angle.value.toFixed(1)+'°')])
  text('frame','交接帧 F'+timing.cut)
  table('hands',['递','接'].flatMap((role,i)=>[
    compare(role+'方腕角',r=>r.hands[i].bendDeg.toFixed(1)+'°'),
    compare(role+'方掌垫距离',r=>r.hands[i].padMm.toFixed(2)+' mm'),
    compare(role+'方手面距离',r=>r.hands[i].skinMm.toFixed(2)+' mm')]))
  text('shift',job.propMm?'道具偏移最大 '+job.propMm.toFixed(2)+' 毫米，出现在 F'+job.peakTick+'。':'道具位置和方向逐帧一致。')
  time.max=timing.frames-1
  status()
  view(side,0)
}
function save(){
  const id=current.index
  const original=current.session.snapshot().stage==='undone'
  const bytes=current.session.exportCopy()
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))
  const link=document.createElement('a')
  link.href=url
  link.download='交接-'+(id+1)+(original?'-原作':'-试排')+'.directorpack'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function fail(e){
  video.pause()
  get('buttons').hidden=true
  text('state','无法继续，请重新打开。'+e.message)
}
async function start(){
  get('buttons').hidden=true
  const bytes=decode(get('data').textContent)
  if(await digest(bytes)!==REVIEW_HASH)throw Error('审片数据已变')
  jobs=JSON.parse(new TextDecoder().decode(bytes))
  for(const job of jobs){
    job.original=decode(job.original)
    job.session=await review({...job,candidate:decode(job.candidate)})
    const button=document.createElement('button')
    button.id='work'+job.index
    button.textContent=job.title
    button.onclick=()=>select(job)
    get('works').append(button)
  }
  for(const action of ['preview','cancel','undo','redo'])get(action).onclick=()=>{
    current.session[action]()
    status()
  }
  get('confirm').onclick=async()=>{
    if(pending)return
    pending=true
    status()
    try{
      const {revision}=current.session.snapshot()
      await current.session.confirm({revision,confirm:true,candidate:current.seal.candidate},current.original)
      save()
    }catch(e){fail(e)}finally{pending=false;status()}
  }
  get('save').onclick=save
  for(const name of ['play','pause','timeupdate','seeked'])video.addEventListener(name,show)
  get('play').onclick=()=>video.paused?video.play().catch(fail):video.pause()
  get('prev').onclick=()=>seek(tick()-1)
  get('next').onclick=()=>seek(tick()+1)
  get('cut').onclick=()=>seek(current.timing.cut)
  get('peak').onclick=()=>seek(current.after.wrist.angle.tick)
  get('loop').onclick=()=>press('loop',video.loop=!video.loop)
  get('speed').onclick=()=>{
    video.playbackRate=video.playbackRate===1 ? .5 : 1
    press('speed',video.playbackRate===.5)
  }
  time.oninput=()=>seek(+time.value)
  for(const id of ['front','reverse'])get(id).onclick=()=>view(id,tick())
  get('buttons').hidden=false
  select(jobs[0])
}
start().catch(fail)
