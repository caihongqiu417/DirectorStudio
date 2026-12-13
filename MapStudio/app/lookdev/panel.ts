import {Session,blank,type Op,type View,type Sky,type Proposal,type World} from '../../sdk/index.js'
import {Viewport,perspective} from '../../renderer/viewport.js'
import {installLook,layers,controls,complete,type Look} from '../../renderer/lookdev/index.js'
import {clean,download,imageCanvas,openProject,saveProject} from '../files.js'
import {mood} from './intent.js'
import './panel.css'

export type SceneChoice={title:string,ops:Op[],view:View}
const names:Record<keyof Sky,string>={
  exposure:'曝光 EV',warmth:'冷暖',sun:'日照',wind:'风力',cloud:'云量',
  hour:'时刻 h',haze:'雾气',wet:'湿度',azimuth:'方位 °',season:'季节'
}

/** Standalone local review. No autosave, no shared workbench globals. */
export function mountLook(root:HTMLElement,choices:SceneChoice[]=[]){
  root.className='look-lab'
  root.innerHTML=`
    <header><strong>造境</strong><span class="caps">光色试片</span>
      <span id="title"></span>
      <button id="open">打开工程</button><input hidden type="file" id="project" accept=".zaojing,.json">
      <button id="undo">撤销</button><button id="redo">恢复</button>
      <button id="save">保存工程</button>
    </header>
    <main>
      <section>
        <div class="stage"><canvas></canvas>
          <div class="tag" id="take"></div>
          <div class="empty" id="empty"><strong>从一处空地开始</strong>选择一组场景试拍，或打开本地工程。</div>
        </div>
        <div class="strip">
          <select id="camera" aria-label="切换机位"></select>
          <button id="walk">走进去</button>
          <button id="time">播放风动</button>
          <input id="seek" aria-label="时间（秒）" type="range" min="0" max="12" step="0.041666667" value="1.25">
          <output id="seconds">1.25 秒</output>
        </div>
        <small id="help">右键旋转 · 中键平移 · 滚轮走近　｜　走进去后用 WASD 移动，拖动转身</small>
      </section>
      <aside>
        <div id="start">
          <h2>试拍场景</h2><div id="choices"></div>
        </div>
        <h2>想要什么氛围？</h2>
        <textarea aria-label="氛围描述" id="text" placeholder="风大点，树下还能看清"></textarea>
        <div class="pair">
          <input id="image" type="file" accept="image/*" hidden>
          <button id="attach">＋ 参考图</button><button class="accent" id="preview">预览改动</button>
        </div>
        <small id="ref">只在本机分析色调，图片不写进工程。</small>
        <div id="pending" hidden>
          <h2>确认这次改动</h2>
          <div id="delta"></div>
          <div class="pair"><button id="before">改动前</button><button id="after">看预览</button></div>
          <div class="pair"><button id="discard">放弃</button><button class="accent" id="approve">采用预览</button></div>
        </div>
        <h2>画面对照</h2>
        <div class="pair"><button id="old">原渲染</button><button id="new">新渲染</button></div>
        <div id="switches"></div>
        <small>这些开关仅供试片。工程会保存已采用的光照和天气参数。</small>
      </aside>
    </main>
    <footer role="status" id="status"></footer>`
  const el=<E extends HTMLElement=HTMLButtonElement>(id:string)=>root.querySelector<E>('#'+id)!
  const canvas=root.querySelector('canvas')!
  const file=el<HTMLInputElement>('project'),image=el<HTMLInputElement>('image')
  const text=el<HTMLTextAreaElement>('text')
  const select=el<HTMLSelectElement>('camera')
  const seek=el<HTMLInputElement>('seek')
  const status=(s:string)=>{el('status').textContent=s}
  const v=new Viewport(canvas,{hit(){},mark(){},move(){},place(){},status,
    lens(l){el('walk').textContent=l==='walk'?'退出行走':'走进去'}})
  v.paused=true
  const look=installLook(v)
  let switches:Look={...complete}
  let session=new Session(blank()),media=new Map<string,Blob>()
  let before=false,busy=false
  let seconds=1.25
  const current=()=>!before&&session.preview?session.preview.world:session.world
  const empty=session.world
  const blankStage=(w:World)=>w===empty
  const checkboxes=new Map<keyof Look,HTMLInputElement>()
  const settings=()=>{
    const enabled=layers.filter(k=>switches[k])
    return enabled.length===layers.length?'新渲染':enabled.length?'自选 '+enabled.length+' 项':'原渲染'
  }
  for(const key of layers){
    const label=document.createElement('label')
    const box=document.createElement('input')
    box.type='checkbox'
    box.addEventListener('change',()=>changeLook({...switches,[key]:box.checked}))
    label.append(box,controls[key])
    el('switches').append(label)
    checkboxes.set(key,box)
  }
  function changeLook(s:Look){
    switches=s
    look.set(s)
    if(v.isReady)v.draw()
    update()
  }
  function update(){
    const p=session.preview,w=current()
    el('title').textContent=w.title
    el('take').textContent=(p?(before?'改动前':'待确认'):'已确认')+'   /   '+settings()
    el('start').hidden=!blankStage(session.world)||!!p||!choices.length
    el('empty').hidden=!blankStage(w)
    el('pending').hidden=!p
    el('old').setAttribute('aria-pressed',String(!layers.some(k=>switches[k])))
    el('new').setAttribute('aria-pressed',String(layers.every(k=>switches[k])))
    el('before').setAttribute('aria-pressed',String(before))
    el('after').setAttribute('aria-pressed',String(!before))
    for(const [key,box] of checkboxes)box.checked=!!switches[key]
    for(const id of ['save','open','preview','attach'])el(id).disabled=!!p
    for(const id of ['preview','attach'])el(id).disabled||=blankStage(w)
    el('time').disabled=el('walk').disabled=blankStage(w)
    el('approve').disabled=before
    text.disabled=!!p
    el('undo').disabled=!!p||!session.canUndo
    el('redo').disabled=!!p||!session.canRedo
    el('time').textContent=v.paused?'播放风动':'暂停'
    el('attach').textContent=image.files?.length?'移除参考图':'＋ 参考图'
    el('ref').textContent=image.files?.[0]?.name||'只在本机分析色调，图片不写进工程。'
  }
  async function task(work:()=>Promise<void>){
    if(busy)return
    busy=true
    root.inert=true
    root.setAttribute('aria-busy','true')
    status('正在准备画面…')
    try{await work()}
    catch(e){status((e as Error).message)}
    finally{busy=false;root.inert=false;root.removeAttribute('aria-busy');update()}
  }
  function stop(){
    seconds=v.cache.clock.value
    v.paused=true
    if(v.lens==='walk')v.look(v.view())
    showTime()
  }
  function showTime(){
    seek.max=String(Math.max(12,Math.ceil(seconds)))
    seek.value=String(seconds)
    el('seconds').textContent=seconds.toFixed(2)+' 秒'
  }
  v.onPicture=()=>{if(!v.paused){seconds=v.cache.clock.value;showTime()}}
  function cameras(w:World){
    select.replaceChildren(new Option('选择机位',''))
    for(const [i,c] of w.cameras.entries())select.add(new Option(c.name,String(i)))
    select.disabled=!w.cameras.length
  }
  async function show(pose?:View){
    const world=current()
    if(pose)v.look(pose)
    await v.show(world,media,blankStage(world))
    cameras(world)
    if(pose&&world.cameras.some(c=>JSON.stringify(c.view)===JSON.stringify(pose)))
      select.value=String(world.cameras.findIndex(c=>JSON.stringify(c.view)===JSON.stringify(pose)))
  }
  function delta(p:Proposal){
    const {diff}=p
    const lines=[p.label]
    if(diff.added.length)lines.push('新增 '+diff.added.length+' 项')
    if(diff.removed.length)lines.push('移除 '+diff.removed.length+' 项')
    if(diff.modified.length)lines.push('修改 '+diff.modified.length+' 项')
    const a=session.world.sky,b=p.world.sky
    for(const key of Object.keys(names) as (keyof Sky)[]){
      if(a[key]!==b[key])lines.push(names[key]+'　'+a[key]+' → '+b[key])
    }
    el('delta').textContent=lines.join('\n')
  }
  async function review(p:Proposal,pose?:View){
    before=false
    delta(p)
    try{await show(pose)}
    catch(e){session.discard(p.id);await show();throw e}
    status('对照改动前后。只有采用后才会更新工程。')
  }
  for(const item of choices){
    const b=document.createElement('button')
    b.textContent=item.title
    b.onclick=()=>task(async()=>{stop();await review(session.propose(item.ops,item.title),item.view)})
    el('choices').append(b)
  }
  el('old').onclick=()=>changeLook({})
  el('new').onclick=()=>changeLook({...complete})
  el('time').onclick=()=>{if(v.paused)v.paused=false;else stop();update()}
  el('walk').onclick=()=>{
    if(v.lens==='walk')stop()
    else{v.setLens('walk');v.paused=false;canvas.focus()}
    update()
  }
  seek.onchange=()=>{
    stopAt(Number(seek.value))
  }
  function stopAt(time:number){
    seconds=time
    v.paused=true
    const cam=v.view()
    v.renderAt(cam,seconds,'beauty')
    v.look(cam)
    showTime();update()
  }
  select.onchange=()=>{
    if(select.value==='')return
    stop()
    v.look(current().cameras[Number(select.value)].view)
    v.draw();update()
  }
  el('attach').onclick=()=>{if(image.files?.length){image.value='';update()}else image.click()}
  image.onchange=update
  el('preview').onclick=()=>task(async()=>{
    stop()
    const ref=image.files?.[0],revision=session.revision
    let pixels:Uint8ClampedArray|undefined
    if(ref){
      const c=await imageCanvas(ref,128)
      pixels=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data
    }
    const values=mood(session.world.sky,text.value,pixels)
    await review(session.propose([{op:'sky',values}],ref?'参考图调光':'调整氛围',revision))
  })
  for(const id of ['before','after'])el(id).onclick=()=>task(async()=>{
    stop()
    before=id==='before'
    await show()
    status(before?'现在是改动前的工程。':'现在是预览。')
  })
  el('discard').onclick=()=>task(async()=>{
    stop()
    session.discard(session.preview!.id)
    before=false
    await show()
    status('已放弃，工程保持原样。')
  })
  el('approve').onclick=()=>task(async()=>{
    if(before||v.active?.site.world!==session.preview?.world)throw Error('请先查看预览。')
    session.approve(session.preview!.id)
    text.value='';image.value=''
    status('已采用，可以继续调整或保存。')
  })
  el('undo').onclick=()=>task(async()=>{stop();await review(session.undo())})
  el('redo').onclick=()=>task(async()=>{stop();await review(session.redo())})
  el('save').onclick=()=>task(async()=>{
    if(session.preview)throw Error('请先采用或放弃预览。')
    download(await saveProject(session.world,media),clean(session.world.title)+'.zaojing')
    status('已生成可继续修改的工程。')
  })
  el('open').onclick=()=>file.click()
  file.onchange=()=>task(async()=>{
    const src=file.files?.[0]
    if(!src)return
    file.value=''
    const p=await openProject(src)
    const next=new Session(p.world)
    stop()
    const prev=session,previousMedia=media
    session=next;media=p.media
    try{await show(p.world.cameras[0]?.view??perspective(p.world.terrain.span,16/9))}
    catch(e){session=prev;media=previousMedia;await show();throw e}
    text.value='';image.value=''
    status('已打开 '+p.world.title)
  })
  const ready=task(async()=>{
    await show()
    stopAt(seconds)
    status('从空工程开始，或打开已有的 .zaojing 文件。')
  })
  return {v,ready,get session(){return session},dispose(){look.dispose();v.dispose();root.replaceChildren()}}
}
