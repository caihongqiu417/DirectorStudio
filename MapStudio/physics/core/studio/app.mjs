import {createSession} from '../take.mjs'
import {edited,controls} from './edit.mjs'
import {optionsFor as guardOptions,signature} from '../grade/portguard/index.mjs'
import {cameraFit,raster} from '../screen/raster.mjs'
import {lanes as trackInfo} from './bake.mjs'
import {fromPackage,savePackage,saveArmTrack,saveLinkedPackage} from '../project/browser.mjs'

const el=id=>document.getElementById(id)
const labels=trackInfo.map(t=>t[0]),colors=trackInfo.map(t=>t[1])
let available=[],selected=0,meshes
const width=el('a').width,height=el('a').height
const targets=['a','b'].map(id=>el(id).getContext('2d',{alpha:false}))
const lanes=el('lanes'),ctx=lanes.getContext('2d')
const laneImage=document.createElement('canvas')
let current,origin,shown,editor,pending,job,bundle,draw,view=0,tick=0,playing=false,start,base,busy=false
let list,options=[],native=false
const comparison=()=>pending?.againstCurrent?current:origin
// Only approved work in this open session can supply a playback cache.
// A different source, including one changed event, falls through to the worker.
const recent=new Map()
function remember(project,cache){
  const key=JSON.stringify(project)
  recent.delete(key)
  recent.set(key,cache)
  if(recent.size>3)recent.delete(recent.keys().next().value)
}
const status=(msg,error=false)=>{el('status').textContent=msg;el('status').className=error?'bad':''}
const toggle=id=>el(id).getAttribute('aria-pressed')==='true'
const fps=()=>origin.fps
const last=()=>origin.frames.length-1
const active=()=>options[Number(el('choice').value)]
const fmt=ms=>(ms/1000).toFixed(2)+' 秒'
const summary=f=>labels.filter((_,i)=>f.flags[i]).join(' · ')||'无标记'
const safe=f=>(...args)=>{try{return f(...args)}catch(error){status(error.message,true)}}
const button=(id,action)=>{el(id).onclick=safe(action)}
function refresh(){
  for(const key of ['save','open','library','pack'])el(key).disabled=busy||!!pending
  el('pack').hidden=!native
  el('armExport').hidden=!current?.performance
  el('arm').disabled=busy||!!pending||!current?.performance
  el('linked').disabled=el('arm').disabled
  el('edit').disabled=busy||!!pending||!options.length
  el('approve').disabled=busy||!pending
  el('discard').disabled=!pending&&!job
  el('undo').disabled=busy||!!pending||!editor.canUndo
  el('redo').disabled=busy||!!pending||!editor.canRedo
  el('revision').textContent='V'+editor.revision
}
function controlFields(){
  const c=active(),panel=el('values')
  panel.replaceChildren()
  if(!c){el('desc').textContent='这个工程没有可调物件。';return}
  if(c.action==='portguard'){
    const select=document.createElement('select')
    select.id='direction'
    select.setAttribute('aria-label','横移方向')
    select.add(new Option('自动 · 垂直于行走方向','auto'))
    select.add(new Option('沿世界 X 轴','x'))
    select.add(new Option('沿世界 Z 轴','z'))
    panel.append(select)
    el('desc').textContent='小腿目标穿入超过 10 毫米时，每隔 10 毫米往两侧试走，最多 80 毫米。计算期间可放弃。'
    return
  }
  if(['retake','release','calf','landing','performance','knee','step','stepfit','angle','retreat'].includes(c.action)){
    el('desc').textContent=c.note
    if(c.action==='release'){
      const label=document.createElement('label'),input=document.createElement('input')
      input.type='number';input.id=label.htmlFor='v0';input.step=1;input.value=c.value
      label.textContent='松手帧（从 0 起）'
      label.append(input)
      panel.append(label)
    }
    return
  }
  const height=c.action==='height',impulse=c.action==='impulse'
  const units=impulse?'牛·秒':'厘米'
  const axes=height?['高度']:['actor','linked','sole'].includes(c.action)?['X','Y','Z','转身']:['X','Y','Z']
  for(const [i,title] of axes.entries()){
    const div=document.createElement('div'),label=document.createElement('label'),input=document.createElement('input')
    input.id=label.htmlFor='v'+i
    input.type='number'
    input.step=impulse?'.01':'1'
    input.disabled=(c.action==='linked'||c.grade||c.action==='place')&&i===1
    input.value=height?Number((c.value*100).toFixed(3)):Array.isArray(c.value)?Number(((c.value[i]??0)*100).toFixed(4)):0
    label.textContent=title+' '+(i===3?'度':units)
    div.append(label,input)
    panel.append(div)
  }
  el('desc').textContent=c.note??(c.grade?'每次从原始步态重算贴坡、涉水和接触。可试 Z 加 75 厘米。':
    c.action==='linked'?'座面和支柱跟随演员一起移动、转向。其他物件留在原处。':
    c.action==='actor'?'整段调整走位，绕起始位置转身。道具保留原位，重新判断接触。':
    height?'改变支撑面和支柱的高度，演员会尝试适应新的位置。':impulse?
    '在当前帧对物件中心施加一次冲量。Y 轴朝上。':'从第一帧起整体移动。输入偏移量，Y 轴朝上。')
}
function makeControls(reset=false){
  options=controls(editor.project)
  if(!editor.project.native)options.push(...guardOptions(editor.project))
  const select=el('choice'),index=select.selectedIndex
  select.replaceChildren(...options.map((c,i)=>new Option(c.label,i)))
  const landing=options.findIndex(c=>['landing','performance','knee','step'].includes(c.action))
  if(landing>=0)select.selectedIndex=landing
  else if(!reset&&options[index])select.selectedIndex=index
  else if(reset&&editor.project.native?.active?.outputId&&options.some(o=>o.fitted))
    select.selectedIndex=options.findIndex(o=>o.fitted)
  else if(reset&&!options.some(o=>o.action==='height')){
    const first=options.findIndex(o=>o.action==='actor')
    if(first>=0)select.selectedIndex=first
  }
  select.onchange=controlFields
  controlFields()
}
function fitPair(left,right){
  if(!left.frames.some(f=>f.actors.length||f.cloth.length||f.bodies.length))throw Error('没有找到可绘制的关节、布料或物件')
  return cameraFit([left,right],{handsOnly:toggle('closeup')})
}
function legTrial(){
  const meta=(pending?.project??editor.project).metadata
  const step=meta?.stepAdjustment,trial=step??meta?.kneeAdjustment
  return {step,trial,peak:step?.after.sole??trial?.after.shin}
}
function setupView(){
  el('left').textContent=pending?.againstCurrent||'原版'
  const fit=fitPair(comparison(),shown)
  const {step,trial,peak}=legTrial()
  const joints=peak&&comparison().frames[peak.tick]?.actors.find(a=>a.id===trial.id)?.joints
  const [a,b]=(step?['Foot','Toes']:['Shin','Foot']).map(k=>joints?.[peak?.side+k])
  const len=a&&b?Math.hypot(...a.map((n,k)=>n-b[k])):0
  el('legView').textContent=step?'脚掌近景':'小腿近景'
  el('legView').hidden=!(len>0)
  if(!(len>0))el('legView').setAttribute('aria-pressed','false')
  if(toggle('legView')){
    // A single camera from the left take stays fixed across both shots.
    fit.center=a.map((v,k)=>(v+b[k])/2)
    fit.span=step?[2.5*len,2.1*len,2.5*len]:[len,1.45*len,len]
    fit.close=true
  }
  // Keep a slight angle on the side so the cloth triangles remain visible.
  draw=raster(fit,width,height,view,.09)
  for(const btn of document.querySelectorAll('[data-view]'))btn.setAttribute('aria-pressed',+btn.dataset.view===view)
  buildLanes()
  paint()
}
function buildLanes(){
  const left=comparison()
  const indices=labels.map((_,i)=>i).filter(i=>left.frames.some(f=>f.flags[i])||
    shown.frames.some(f=>f.flags[i])||i===5||i===4&&options.some(o=>o.action==='impulse'))
  lanes.height=indices.length*21+3
  lanes.style.minHeight=indices.length*19+'px'
  laneImage.width=lanes.width
  laneImage.height=lanes.height
  const c=laneImage.getContext('2d'),len=shown.frames.length
  const w=lanes.width/len
  el('jumps').replaceChildren()
  for(const [row,i] of indices.entries()){
    const y=21*row+2
    c.fillStyle='#222c38'
    c.fillRect(0,y,lanes.width,18)
    c.fillStyle=colors[i]
    for(const f of shown.frames)if(f.flags[i])c.fillRect(Math.floor(f.tick*w),y,Math.ceil(w),18)
    const starts=shown.frames.filter(f=>f.flags[i]&&(i>=16||!shown.frames[f.tick-1]?.flags[i])).map(f=>f.tick)
    const b=document.createElement('button')
    b.textContent=labels[i]
    b.dataset.lane=String(i)
    b.style.color=colors[i]
    const before=left.frames.filter(f=>f.flags[i]&&(i>=16||!left.frames[f.tick-1]?.flags[i])).map(f=>f.tick)
    const markers=starts.length?starts:before
    b.disabled=!markers.length
    b.title=markers.length?(starts.length?'跳到下一次':'原版曾发生')+' · F'+markers.join('、F'):'没有记录'
    b.onclick=()=>seek(markers.find(n=>n>tick)??markers[0])
    if(!starts.length&&before.length){
      c.fillStyle=colors[i]
      for(const f of left.frames)if(f.flags[i])c.fillRect(Math.floor(f.tick*w),y+14,Math.ceil(w),2)
    }
    el('jumps').append(b)
  }
  const count=(cache,i)=>cache.frames.filter(f=>f.flags[i]).length
  const messages=indices.map(i=>{
    const now=count(shown,i),before=count(left,i)
    return labels[i]+' '+now+(i>=16&&i<=18?' 段':' 帧')+(before!==now?'（原 '+before+'）':'')
  })
  if(shown.skin){
    const {minimum,tick,hits}=shown.skin
    messages.push('播放器整帧实测，相交 '+hits+' 帧，最近 '+minimum.toFixed(2)+' 毫米（第 '+tick+' 帧）')
  }
  if(shown.intervals){
    const {total,issues}=shown.intervals
    messages.push('帧间线性检查 '+total+' 段，'+issues+' 段需查')
  }else if(options.some(o=>o.action==='retake'))
    messages.push('帧间未检查')
  if(shown.landing){
    const {first,lowest}=shown.landing
    messages.push(first?'按外形落地 · 第 '+first.tick+' 帧首次受力':'按外形重算 · 片段内尚未落地')
    if(lowest.gapMm<-.005)messages.push('最深穿地 '+(-lowest.gapMm).toFixed(2)+' 毫米（第 '+lowest.tick+' 帧）')
  }
  if(shown.angle)messages.push(shown.angle.note)
  if(shown.performance){
    const {exchange,release}=shown.performance
    messages.push('手臂轨道 · 第 '+exchange+' 帧交接，第 '+release+' 帧开始松指')
  }
  const {step,trial}=legTrial()
  if(trial){
    const {before,after}=trial
    const mm=n=>n.toFixed(2)
    messages.push('骨点估算 · 最大小腿穿入 '+mm(before.shin.depth)+' → '+mm(after.shin.depth)+
      ' 毫米（第 '+after.shin.tick+' 帧），脚掌 '+mm(before.sole.depth)+' → '+mm(after.sole.depth)+
      ' 毫米，支撑脚跟漂移 '+mm(before.drift)+' → '+mm(after.drift)+' 毫米')
    if(step)messages.push('脚掌最深在第 '+after.sole.tick+' 帧。'+(step.strategy==='stepfit'?'脚掌':'单脚')+'进入超过 1 毫米的帧数 '+
      before.over1+' → '+after.over1+'，超过 5 毫米 '+before.over5+' → '+after.over5+
      '。箱子同帧最大偏移 '+mm(step.pathMm)+' 毫米。')
    if(step?.strategy==='stepfit')messages.push('另有不超过 1 毫米的轻擦 '+
      (before.overAny-before.over1)+' → '+(after.overAny-after.over1)+' 帧，同帧双脚只计一次。')
  }
  el('summary').textContent=messages.join('　')+(shown.diagnostics.length?'　'+shown.diagnostics.slice(0,3).join('，'):'')
}
function paint(){
  if(!draw)return
  const now=[comparison().frames[tick],shown.frames[tick]]
  for(let i=0;i<2;i++){
    const pixels=draw(now[i],toggle('cloth'),toggle('field'),meshes)
    targets[i].putImageData(new ImageData(pixels,width,height),0,0)
  }
  el('stateA').textContent=summary(now[0])
  el('stateB').textContent=summary(now[1])
  el('detail').textContent=now.some(f=>f.details.length)?
    [el('left').textContent,'右侧'].map((s,i)=>s+' '+(now[i].details.join(' · ')||'无')).join('　　 '):''
  el('scrub').value=tick
  el('clock').textContent='F '+tick+' / '+last()+'   '+(tick/fps()).toFixed(2)+' s'
  ctx.clearRect(0,0,lanes.width,lanes.height)
  ctx.drawImage(laneImage,0,0)
  ctx.fillStyle='#ffddac'
  ctx.fillRect(Math.floor((tick+.5)/shown.frames.length*lanes.width),0,2,lanes.height)
}
function stop(){playing=false;el('play').textContent='播放';cancelAnimationFrame(list)}
function seek(n){stop();tick=Math.max(0,Math.min(last(),n));paint()}
function render(ms){
  if(!playing)return
  const next=base+Math.floor((ms-start)*fps()*(toggle('slow')?.0005:.001))
  if(next>last()&&!toggle('loop')){seek(last());return}
  const n=Math.max(0,next%origin.frames.length)
  if(n!==tick){tick=n;paint()}
  list=requestAnimationFrame(render)
}
function play(){
  if(playing){stop();return}
  if(tick===last())seek(0)
  playing=true
  base=tick;start=performance.now()
  el('play').textContent='暂停'
  list=requestAnimationFrame(render)
}
function right(cache,title){
  shown=cache
  el('right').textContent=title
  setupView()
}
function open(project,cache,index=-1){
  el('closeup').setAttribute('aria-pressed','false')
  el('legView').setAttribute('aria-pressed','false')
  fitPair(cache,cache)
  stop()
  editor=createSession(project)
  native=!!project.native
  el('save').textContent=native?'另存试拍记录':'另存已确认版本'
  el('saveNote').textContent=project.native?.fitted?'鞋服碰撞会按原动作推动道具。复核提示只检查剩余关节球。确认后另存道具轨迹，保留原表演。':
    project.native?.kind==='contact'?'碰撞球与盒子重叠超过 1 毫米时会提示复核。确认后可另存道具运动，原表演不变。':
    native?'确认后可另存导演作品。手掌和手腕按实测点示意。试拍记录保留求解参数，原文件不变。':
    '每次改动先在右侧试拍。确认后保留在本页，关闭前请另存。打开文件会开始新的编辑记录。'
  tick=0;pending=null;busy=false
  origin=current=cache
  meshes=project.systems.scene?.scene?.meshes
  el('closeup').hidden=!cache.frames.some(f=>f.actors.some(a=>Object.values(a.hands??{}).some(h=>h?.palm)))
  el('cloth').hidden=!cache.frames.some(f=>f.cloth.length)
  el('field').hidden=!cache.frames.some(f=>f.fields.length)
  for(const key of ['cloth','field'])el(key).setAttribute('aria-pressed','true')
  recent.clear()
  remember(project,cache)
  el('scrub').max=last()
  const originTitle=project.title||project.metadata?.origin
  el('subtitle').textContent=[index===-1&&originTitle?(project.metadata?.levelWalk?'源镜头 · ':'')+originTitle:null,fps()+' 帧/秒',(last()+1)+' 帧',fmt((last()+1)*1000/fps())].filter(Boolean).join('  ·  ')
  selected=index
  el('library').querySelector('option[value="-1"]')?.remove()
  if(index<0)el('library').add(new Option(project.title||'外部作品','-1'))
  el('library').value=String(selected)
  el('context').textContent=project.metadata?.description??''
  el('context').hidden=!el('context').textContent
  makeControls(true)
  right(cache,'当前镜头')
  refresh()
  status('已载入镜头。先选一项调整，再计算预览。')
}
function cancel(message,error=false){
  job?.terminate()
  job=null;busy=false
  if(pending?.id!=null)editor.discard(pending.id)
  pending=null
  right(current,'当前镜头')
  refresh()
  status(message,error)
}
function solve(project,opened=false,index=-1,validate,alternate){
  busy=true
  refresh()
  status('正在计算…')
  const worker=job=new Worker(bundle)
  worker.onerror=e=>{if(job===worker)cancel(e.message||'无法启动计算',true)}
  worker.onmessage=async({data})=>{
    if(worker!==job)return
    if(data.progress){
      const phases=pending?.request?.action==='stepfit'?['','原走位','试算推箱','复查箱面','再算推箱','复查箱面']:
        pending?.request?.action==='step'?['','原走位','小步调整','加大调整']:['','原走位','完整调整','一半调整']
      const pass=data.stage||(data.phase?phases[data.phase]:'正在计算')
      status(pass+' '+data.progress+' / '+project.frames.length+' 帧');return
    }
    if(data.trial&&pending?.request?.action==='portguard'){
      try{
        const [base,result]=await Promise.all([signature(editor.project),signature(data.trial.project)])
        if(worker!==job)return
        if(base!==data.trial.signature||result!==data.trial.candidate)throw Error('试走版本已变化，请重新试算')
      }catch(e){if(worker===job)cancel(e.message,true);return}
    }
    worker.terminate();job=null;busy=false
    try{
      if(data.error)throw Error(data.error)
      if(data.unchanged){cancel(data.unchanged);return}
      if(data.trial){
        if(!pending?.request||opened)throw Error('本轮试拍已结束')
        pending={...editor.propose(data.trial.project),againstCurrent:'已确认 · 调整前',
          title:pending.request.action==='portguard'?'试走两侧 · 待确认':pending.request.action==='stepfit'?'减少擦碰 · 重算':pending.request.action==='step'?'调整脚步 · 重算':'调整膝盖 · 重算',note:data.trial.note}
      }
      const {result}=data
      if(opened){
        try{validate?.(result)}catch(error){
          if(!alternate)throw error
          const next=alternate()
          solve(next.source,true,index,next.validate)
          return
        }
        open(project,result,index)
        return
      }
      right(result,pending.title)
      refresh()
      const warning=result.frames.filter(f=>f.flags[5]).length
      const missing=result.frames.find(f=>f.flags[15])
      const intervals=result.intervals?.issues
      const advice=intervals?'有 '+intervals+' 段需要检查，请点帧间标记。':missing?'第 '+missing.tick+' 帧没有座面支撑。'+
        (options.some(o=>o.action==='linked')?'放弃后可选“带座具走位”。':'请调整走位。'):
        warning?warning+' 帧需复核，请检查接触。':'请检查右侧预览。'
      status('计算用时 '+fmt(result.ms)+'。'+advice+(pending.note||''))
      if(missing||intervals)el('status').className='warn'
    }catch(e){cancel(e.message,true)}
  }
  worker.postMessage({project,request:pending?.request})
}
function propose(mode){
  stop()
  if(mode==='edit'){
    const c=active(),values=[...el('values').querySelectorAll('input')].map(i=>i.valueAsNumber)
    if(['knee','step','stepfit','portguard'].includes(c.action)){
      pending={request:{action:c.action,id:c.id,boxId:c.boxId},project:editor.project}
      if(c.action==='portguard')pending.request.direction=el('direction').value
      try{solve(pending.project)}catch(e){cancel(e.message,true)}
      return
    }
    const value=c.action==='release'?values[0]:c.action==='height'?values[0]/100:c.action==='impulse'?values:values.slice(0,3).map(v=>v/100)
    if(!native&&!['sole','calf'].includes(c.action)&&(c.action==='height'?value===c.value:values.every(x=>x===0)))throw Error('请先修改数值。')
    const notes=[],yaw=(values[3]??0)*Math.PI/180
    pending=editor.propose(edited(editor.project,{...c,value,tick,yaw},m=>notes.push(m)))
    if(c.action==='release'&&pending.project.native.releaseSample&&pending.project.native.releaseSample.start!==value)
      notes.push('此时刻仅重算道具，手势沿用原版，需要在导演片场复核。')
    pending.note=notes.join(' ')
    pending.againstCurrent=c.action==='landing'?'已确认 · 盒形':['performance','angle'].includes(c.action)?'已确认 · 落地版':''
    if(c.action==='performance'&&current.angle)pending.againstCurrent='已确认 · 持物角度'
    pending.title=c.action==='angle'?'换持物角度 · 实采':c.action==='performance'?'肘部和手指 · 实采':c.action==='place'||c.action==='landing'?c.label:native?'试拍 · F'+pending.project.native.active.start+' 松手':c.action==='impulse'?'施力预览 · F'+tick:c.action==='height'?c.label+' · '+values[0]+' 厘米':
      ['actor','linked','sole','calf'].includes(c.action)?c.label:'修改预览'
    if(c.action==='performance'&&current.angle)pending.title='缓缓松指 · 实采'
    if(c.action==='performance'&&pending.project.native?.active?.retreat)pending.againstCurrent='已确认 · 退手'
    if(c.action==='retreat'){
      pending.againstCurrent='已确认 · 持物角度'
      pending.title='收回接收者的手 · 实采'
    }
  }else{
    pending=editor[mode]()
    pending.title=mode==='undo'?'撤销预览':'重做预览'
    const cached=recent.get(JSON.stringify(pending.project))
    if(cached){
      right(cached,pending.title)
      refresh()
      status('已读取同一版本的缓存。请检查右侧预览。')
      return
    }
  }
  try{solve(pending.project)}catch(e){cancel(e.message,true)}
}
function bind(){
  const library=el('library')
  library.hidden=available.length<2
  library.replaceChildren(...available.map((p,i)=>new Option(p.title||p.metadata?.origin||'镜头 '+(i+1),String(i))))
  library.onchange=()=>{
    const index=+library.value
    library.value=String(selected)
    if(index<0)return
    if(index===selected&&!editor.revision)return
    if(editor.revision&&!confirm('切换镜头会结束本次编辑，是否已另存？'))return
    stop()
    try{solve(available[index],true,index)}catch(e){cancel(e.message,true)}
  }
  button('preview',()=>propose('edit'))
  button('undo',()=>propose('undo'))
  button('redo',()=>propose('redo'))
  button('approve',()=>{
    const resetComparison=pending.againstCurrent
    const project=editor.approve(pending.id)
    remember(project,shown)
    current=shown;pending=null
    el('right').textContent='已确认 · V'+editor.revision
    if(resetComparison)setupView()
    makeControls()
    refresh()
    status('已确认。另存镜头可以继续编辑。')
  })
  button('discard',()=>cancel('已放弃，保留当前版本。'))
  button('play',play)
  button('prev',()=>seek(tick-1))
  button('next',()=>seek(tick+1))
  button('closeup',()=>{
    el('legView').setAttribute('aria-pressed','false')
    el('closeup').setAttribute('aria-pressed',!toggle('closeup'))
    setupView()
  })
  button('legView',()=>{
    const active=!toggle('legView')
    el('closeup').setAttribute('aria-pressed','false')
    el('legView').setAttribute('aria-pressed',active)
    if(active)seek(legTrial().peak.tick)
    setupView()
  })
  el('scrub').oninput=e=>seek(Number(e.target.value))
  const jump=e=>seek(Math.floor(e.offsetX/lanes.clientWidth*origin.frames.length))
  lanes.onpointerdown=e=>{lanes.setPointerCapture(e.pointerId);jump(e)}
  lanes.onpointermove=e=>{if(e.buttons===1)jump(e)}
  for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>{view=+b.dataset.view;setupView()}
  for(const id of ['cloth','field','slow','loop'])button(id,()=>{
    el(id).setAttribute('aria-pressed',!toggle(id))
    if(id==='slow'&&playing){stop();play()}else paint()
  })
  onkeydown=e=>{
    if(['INPUT','SELECT'].includes(e.target.tagName))return
    if(e.key===' ')play()
    else if(e.key==='ArrowRight')seek(tick+1)
    else if(e.key==='ArrowLeft')seek(tick-1)
    else return
    e.preventDefault()
  }
  async function downloadNative(kind){
    const arm=kind==='arm',linked=kind==='linked'
    if(!native||busy||pending||(arm||linked)&&!current.performance)return
    stop();busy=true;refresh()
    try{
      const source=editor.project
      const save=arm?saveArmTrack:linked?saveLinkedPackage:savePackage
      const bytes=await save(source,current)
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))
      a.download=source.native.file.replace(/\.directorpack$/i,'')+'-试拍-V'+editor.revision+
        (arm?'.combined.json':linked?'-联动.directorpack':'.directorpack')
      a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),2000)
      status(linked?'已另存联动作品。用本工作台或已接入的播放器打开，能看到'+(current.angle?'松指。':'肘部和松指。'):
        arm?'已另存配套手臂轨道。请与同一版导演作品一起使用。':current.performance?'已另存普通导演作品。如需'+(current.angle?'松指':'肘部和松指')+'，请另存联动作品。':
        source.native.active?'已导出新作品。可在导演片场打开，继续修改道具关键帧。':'没有已确认的变动，已导出原版副本。')
    }catch(e){status(e.message,true)}finally{busy=false;refresh()}
  }
  for(const id of ['pack','arm','linked'])el(id).onclick=()=>downloadNative(id)
  button('save',()=>{
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([JSON.stringify(editor.project)],{type:'application/json'}))
    link.download='scene-v'+editor.revision+'.take.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),2000)
  })
  el('open').onchange=async e=>{
    const file=e.target.files[0]
    if(!file)return
    e.target.value=''
    if(busy||pending)return
    let loading=true
    stop();busy=true;refresh();status('正在核对作品…')
    try{
      if(file.size>256*1024**2)throw Error('作品超过离线版容量')
      const opened=/\.directorpack$/i.test(file.name)?
        await fromPackage(new Uint8Array(await file.arrayBuffer()),file.name,available):{source:JSON.parse(await file.text())}
      const project=opened.source
      if(project.format!=='cine/take@1'||!project.frames?.length)throw Error('请选择包含动作帧的镜头工程')
      project.systems??={}
      if(editor.revision&&!confirm('打开另一个工程会结束本次编辑，是否已另存？')){status('保留当前版本。');return}
      solve(project,true,-1,opened.validate,opened.alternate)
      loading=false
    }catch(e){cancel(e.message,true)}
    finally{if(loading){busy=false;refresh()}}
  }
}
async function unpack(id){
  const raw=atob(el(id).textContent)
  const bytes=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')))
}
async function startUI(){
  const code=await (await unpack('solver')).arrayBuffer()
  bundle=URL.createObjectURL(new Blob([code],{type:'text/javascript'}))
  const {project,cache,library=[]}=await (await unpack('data')).json()
  available=[project,...library]
  bind()
  open(project,cache,0)
}
startUI().catch(e=>status(e.message,true))
