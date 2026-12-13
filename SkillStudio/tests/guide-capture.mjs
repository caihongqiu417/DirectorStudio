// Chrome + Playwright. Call after page.goto and after the workbench is ready.
// const {chapter,click,drag,finish}=await beginGuide(page,outputDirectory)
// await chapter(1,'选动作','先选一个起手姿势，再调整出手时间。')
// await click(page.getByRole('button',{name:'动作',exact:true}))
// await finish()
import {createWriteStream} from 'node:fs'
import {access,mkdir,unlink} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

const size={width:1440,height:992}
const fps=30

function install(){
  if(document.getElementById('guide-capture'))throw Error('此页面已经开始录制。')
  const style=document.createElement('style')
  style.textContent=`
    html,body{margin:0!important;height:992px!important;overflow:hidden!important}
    body{padding-top:92px!important;box-sizing:border-box!important}
    #app,#app .desk{height:900px!important;min-height:0!important}
    html *{cursor:none!important}
  `
  document.head.appendChild(style)
  const host=document.createElement('div')
  host.id='guide-capture'
  host.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden'
  document.body.appendChild(host)
  const layer=host.attachShadow({mode:'open'})
  layer.innerHTML=`<style>
    *{box-sizing:border-box;pointer-events:none}
    #bar{position:absolute;inset:0 0 auto;height:92px;display:flex;align-items:center;padding:0 34px;
      background:linear-gradient(108deg,#102630,#0c1b2b 54%,#101b2a);
      color:#f5faff;border-bottom:1px solid #90efd45c;
      font:500 21px/1.35 "Microsoft YaHei UI","PingFang SC",sans-serif}
    #number{font:600 31px/1 "Segoe UI",sans-serif;color:#97f3d8;letter-spacing:1px;font-variant-numeric:tabular-nums}
    #slash{height:32px;width:2px;transform:skew(-18deg);background:#82e2cb99;margin:0 24px}
    #title{font-weight:700;font-size:28px;letter-spacing:.8px;white-space:nowrap;flex:none}
    #detail{margin-left:29px;padding-left:28px;border-left:1px solid #acc6d448;color:#c7d9e8}
    #pointer{position:absolute;width:32px;height:38px;top:-3px;left:-3px;opacity:0;
      will-change:transform;filter:drop-shadow(0 2px 2px #031225aa)}
    #pointer svg{display:block;width:32px;height:38px;transition:transform .095s;transform-origin:3px 3px}
    #pointer.pressed svg{transform:scale(.81)}
    .pulse{position:absolute;border-radius:50%;width:46px;height:46px;left:-23px;top:-23px;
      border:3px solid #9bffe1;box-shadow:0 0 0 1px #173b46aa,0 0 13px #3ee1ba88;background:#60ffd83b}
  </style>
  <div id="bar"><span id="number"></span><span id="slash"></span><span id="title"></span><span id="detail"></span></div>
  <div id="pointer"><svg viewBox="0 0 32 38"><path d="M3 3L28 21L17.5 22L23.5 33L17.5 36L11.4 24.2L3 31Z"
    stroke="#071e2c" stroke-width="3.6" stroke-linejoin="round" fill="#9ef6dc"/>
    <path d="M3 3L28 21L17.5 22L23.5 33L17.5 36L11.4 24.2L3 31Z"
    stroke="white" stroke-width="1.55" stroke-linejoin="round" fill="none"/></svg></div>`
  const byId=id=>layer.getElementById(id)
  const pointer=byId('pointer')
  const events=new AbortController()
  const on=(name,handler)=>window.addEventListener(name,handler,{capture:true,passive:true,signal:events.signal})
  function move({clientX:x,clientY:y}){
    if(!Number.isFinite(x)||!Number.isFinite(y))return
    pointer.style.transform='translate3d('+x+'px,'+y+'px,0)'
    pointer.style.opacity='1'
    host.guide.position={x,y}
  }
  function pulse(e){
    move(e)
    const ring=document.createElement('div')
    ring.className='pulse'
    ring.style.left=(e.clientX-23)+'px'
    ring.style.top=(e.clientY-23)+'px'
    layer.insertBefore(ring,pointer)
    ring.animate([{opacity:1,transform:'scale(.32)'},{opacity:0,transform:'scale(1.62)'}],
      {duration:480,easing:'cubic-bezier(.18,.76,.46,1)',fill:'forwards'}).onfinish=()=>ring.remove()
  }
  const up=()=>pointer.classList.remove('pressed')
  on('pointermove',move)
  on('pointerdown',e=>{pointer.classList.add('pressed');pulse(e)})
  on('pointerup',up)
  on('dragover',move)
  on('dragend',up)
  on('drop',e=>{up();pulse(e)})
  host.guide={
    chapter({number,title,detail,animate}){
      byId('number').textContent=String(number).padStart(2,'0')
      byId('title').textContent=title
      const note=byId('detail')
      note.textContent=detail
      note.style.display=detail?'block':'none'
      note.style.fontSize='21px'
      for(let px=20;px>=15&&note.offsetHeight>70;px--)note.style.fontSize=px+'px'
      if(note.offsetHeight>84)throw Error('请缩短本章说明。')
      if(animate)for(const el of [byId('number'),byId('title'),note]){
        el.animate([{opacity:.32,transform:'translateY(5px)'},{opacity:1,transform:'none'}],
          {duration:215,easing:'ease-out'})
      }
    },
    remove(){events.abort();style.remove();host.remove()}
  }
  move({clientX:765,clientY:672})
}

async function center(locator){
  await locator.waitFor({state:'visible'})
  await locator.scrollIntoViewIfNeeded()
  const box=await locator.boundingBox()
  if(!box)throw Error('找不到需要操作的控件。')
  return {x:box.x+box.width/2,y:box.y+box.height/2}
}

export async function beginGuide(page,dir){
  const output=resolve(dir)
  await mkdir(output,{recursive:true})
  const movie=join(output,'guide.mp4')
  try{await access(movie);throw Error('guide.mp4 已存在，请换新的录制目录。')}
  catch(e){if(e.code!=='ENOENT')throw e}
  const previous=page.viewportSize()
  await page.setViewportSize(size)
  await page.evaluate(install)
  await page.evaluate(()=>document.fonts.ready.then(()=>true))
  const session=await page.context().newCDPSession(page)
  const temp=join(output,'.guide-'+randomUUID()+'.mjpeg')
  const sink=createWriteStream(temp,{flags:'wx'})
  let issue
  sink.on('error',e=>{issue=e})
  await once(sink,'open')
  let active=false,stopped=false,first,latest,frames=0,received=0,done
  const chapters=[]
  // Chrome only sends frames on updates. Repeat the previous JPEG up to the
  // next wall-clock tick to retain reading pauses and real playback speed.
  function emitUntil(t){
    if(!latest||issue)return
    const end=Math.round((t-first)*fps/1000)
    while(frames<end){sink.write(latest);frames++}
  }
  function receive({metadata,data,sessionId}){
    session.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
    if(stopped||issue)return
    const stamp=metadata.timestamp*1000
    const now=Math.abs(stamp-Date.now())<15000?stamp:Date.now()
    if(now<first)return
    emitUntil(now)
    latest=Buffer.from(data,'base64')
    received++
  }
  session.on('Page.screencastFrame',receive)
  async function chapter(number,title,detail=''){
    if(stopped)throw Error('录屏已经结束。')
    if(issue)throw issue
    await page.evaluate(data=>document.getElementById('guide-capture').guide.chapter(data),{number,title,detail,animate:active})
    chapters.push({number,title,detail,seconds:first==null?0:(Date.now()-first)/1000})
    if(!active){
      // Prime the first frame explicitly. Chrome can otherwise reuse a cached
      // compositor frame from before the first chapter text was painted.
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))
      const initial=await session.send('Page.captureScreenshot',{format:'jpeg',quality:94,fromSurface:true,captureBeyondViewport:false})
      latest=Buffer.from(initial.data,'base64')
      first=Date.now()
      active=true
      await session.send('Page.startScreencast',{format:'jpeg',quality:94,maxWidth:size.width,maxHeight:size.height,everyNthFrame:1})
    }
    await delay(760)
  }
  async function glide(to,dragging=false){
    const from=await page.evaluate(()=>document.getElementById('guide-capture').guide.position)
    const dx=to.x-from.x,dy=to.y-from.y,distance=Math.hypot(dx,dy)
    const duration=Math.min(840,(dragging?480:245)+distance*.34)
    const start=performance.now()
    for(;;){
      const t=Math.min(1,(performance.now()-start)/duration)
      const u=t*t*(3-2*t)
      const curve=dragging?0:Math.min(28,distance*.039)*Math.sin(u*Math.PI)
      await page.mouse.move(from.x+dx*u,from.y+dy*u-curve)
      if(t===1)break
      await delay(12)
    }
    await delay(90)
  }
  async function click(locator){
    await glide(await center(locator))
    await locator.click({delay:86})
    await delay(275)
  }
  async function drag(source,target){
    const from=await center(source)
    const to=await center(target)
    await glide(from)
    await page.mouse.down()
    try{
      await delay(160)
      await glide(to,true)
      // Native HTML drag/drop needs a second pointer event over the drop zone.
      await page.mouse.move(to.x,to.y)
      await delay(145)
    }finally{await page.mouse.up()}
    await delay(380)
  }
  async function end(){
    if(active&&!page.isClosed())await delay(780)
    stopped=true
    if(active)await session.send('Page.stopScreencast').catch(()=>{})
    session.off('Page.screencastFrame',receive)
    emitUntil(Date.now())
    if(!issue){
      sink.end()
      await once(sink,'close')
    }
    await session.detach().catch(()=>{})
    if(!page.isClosed()){
      await page.evaluate(()=>document.getElementById('guide-capture')?.guide.remove())
      if(previous)await page.setViewportSize(previous)
    }
    if(issue)throw issue
    if(!frames){await unlink(temp);throw Error('没有可用画面，请先调用 chapter。')}
    // Encoding after capture keeps CPU contention out of playback and dragging.
    const encoder=spawn('ffmpeg',['-hide_banner','-loglevel','error','-n',
      '-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i',temp,
      '-an','-c:v','libx264','-threads','6','-preset','veryfast','-crf','15',
      '-pix_fmt','yuv420p','-movflags','+faststart',movie],
      {windowsHide:true,stdio:['ignore','ignore','pipe']})
    let errors=''
    encoder.stderr.on('data',b=>{errors=(errors+b).slice(-1000)})
    const [status]=await once(encoder,'close')
    if(status)throw Error('视频编码失败，原帧保留在 '+temp+'。'+errors)
    await unlink(temp)
    return {movie,seconds:frames/fps,frames,received,chapters}
  }
  async function scrub(track,ratio){
    const rect=await track.boundingBox()
    const point={x:rect.x+rect.width*ratio,y:rect.y+rect.height/2}
    await glide(point)
    await page.mouse.click(point.x,point.y,{delay:94})
  }
  return {chapter,click,drag,scrub,finish(){return done??=end()}}
}
