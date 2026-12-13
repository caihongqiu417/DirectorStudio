import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {strToU8,zipSync} from 'fflate'
import {start} from './serve.mjs'

const root=process.env.PLAY_REVIEW||join(homedir(),'Documents','ZaojingReview','play-scene-1212-b')
await mkdir(root,{recursive:true})
const folder=await mkdtemp(join(root,'playback-'))
const frames=join(folder,'frames')
await mkdir(frames)
const software=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']
const executablePath=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
const external=process.env.PLAY_URL&&new URL(process.env.PLAY_URL)
if(external)assert.ok(external.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(external.hostname),'PLAY_URL 只允许本机服务')
const host=external?{url:external.href,close(){}}:await start()
const browser=await chromium.launch({headless:true,executablePath,args:software})
const rows=[],coverage=[],errors=[],outside=[]
const write=(name,data)=>writeFile(join(folder,name),JSON.stringify(data,null,2))
const opt={radius:.28,spacing:1,margin:8,maxRelative:.1}
console.log(folder)

const archive=join(folder,'occluder.zaojing')
async function createCover(){
  const {blank,Session}=await import('../../sdk/index.ts'),{twoPoints}=await import('../../app/playability/probe.ts')
  const project=new Session(blank('墙后走过',1))
  const p=project.propose([{op:'terrain',values:{span:16}},...[1,-1].map(sign=>({op:'insert',node:{
    id:'wall'+sign,name:'挡视线的墙',position:[sign*.55,0,sign*1.6],body:{kind:'shape',width:1.9,depth:.55,height:3.1,surface:'brick'}}}))])
  const wall=project.approve(p.id),rules=twoPoints(wall,[[-3,0],[3,0]],opt)
  await writeFile(archive,zipSync({'world.json':strToU8(JSON.stringify(wall))}))
  await write('occluder.json',{rules,options:opt})
}

async function session(cached,fixed=false,example=false){
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1})
  page.setDefaultTimeout(240000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
    const uri=route.request().url()
    if(uri.startsWith(host.url)&&!uri.includes('/api/')||uri.startsWith('blob:')||uri.startsWith('data:'))
      return route.continue()
    outside.push(uri);return route.abort()
  })
  if(fixed)await page.clock.install({time:new Date()})
  const click=async name=>{
    const button=page.getByRole('button',{name,exact:true})
    if(!fixed||!page.playPaused)return button.click()
    await button.waitFor()
    const bounds=await button.boundingBox()
    await page.mouse.click(bounds.x+bounds.width/2,bounds.y+bounds.height/2)
  }
  const scene=page.locator('canvas[aria-label="三维场景"]')
  const ready=()=>page.locator('canvas[data-ready=true]').waitFor()
  const arrived=state=>page.locator('canvas[data-travel='+state+']').waitFor({timeout:240000})
  const file=async(name,path)=>{
    const event=page.waitForEvent('filechooser')
    await click(name)
    await (await event).setFiles(path)
  }
  const state=()=>scene.evaluate(canvas=>{
    const gl=canvas.getContext('webgl2')
    return {path:canvas.dataset.renderPath,reason:canvas.dataset.fullReason,staticBuilds:+(canvas.dataset.staticBuilds||0),
      actorFrames:+(canvas.dataset.actorFrames||0),feet:canvas.dataset.feet&&JSON.parse(canvas.dataset.feet),
      camera:JSON.parse(canvas.dataset.camera),travel:canvas.dataset.travel,depthBits:gl.getParameter(gl.DEPTH_BITS),
      stencilBits:gl.getParameter(gl.STENCIL_BITS),samples:gl.getParameter(gl.SAMPLES)}
  })
  const cdp=await page.context().newCDPSession(page)
  const photo=async(path,jpg=false)=>{
    await page.mouse.move(1,1)
    const options=jpg?{format:'jpeg',quality:89}:{format:'png'}
    const {data}=await cdp.send('Page.captureScreenshot',options)
    await writeFile(path,Buffer.from(data,'base64'))
  }
  const url=new URL(host.url)
  if(cached!=='default')url.searchParams.set('sceneCache',cached?'on':'off')
  if(example)url.searchParams.set('example','preview')
  await page.goto(url.href);await ready()
  return {page,click,scene,ready,arrived,file,state,photo}
}
async function recordPlay(cached){
  const t=await session(cached),{page,click,arrived,scene,state,photo}=t
  try{
    await click('体验街景');await click('确认修改')
    await arrived('blocked')
    const preview=await state()
    console.log('street',cached,preview.path,preview.reason,preview.depthBits,preview.samples)
    await scene.evaluate(canvas=>{
      const samples=[]
      const observer=new MutationObserver(()=>{
        if(canvas.dataset.travel==='walking')samples.push(performance.now())
      })
      observer.observe(canvas,{attributes:true,attributeFilter:['data-feet']})
      window.finishSample=()=>{observer.disconnect();return samples}
    })
    await click('绕过去');await arrived('arrived')
    const times=await page.evaluate(()=>window.finishSample())
    const ms=times.slice(1).map((n,i)=>n-times[i]).filter(n=>n>0).sort((a,b)=>a-b)
    const mode=cached?'cached':'full'
    const row={mode,count:times.length,durationMs:times.at(-1)-times[0],ms,
      medianMs:ms[Math.floor(ms.length/2)],p95ms:ms[Math.floor(ms.length*.95)],preview,after:await state()}
    rows.push(row);await write('speed.json',rows)
    await photo(join(folder,mode+'-street.png'))
    console.log('perf',mode,row.count,row.medianMs,row.p95ms)
    if(cached&&preview.path!=='cached')throw Error('街景缓存没有启用 '+preview.reason)
  }catch(err){
    console.error('运动状态',await state(),await page.locator('body').innerText());throw err
  }finally{await page.close()}
}
const raw=file=>execFileSync('ffmpeg',['-v','error','-threads','1','-i',file,'-pix_fmt','rgb24','-f','rawvideo','-frames:v','1','-'],
  {maxBuffer:11*1024*1024,windowsHide:true})
function difference(a,b,x,y,r=7){
  let sum=0,changed=0,pixels=0
  for(let j=y-r;j<=y+r;j++)for(let i=x-r;i<=x+r;i++){
    const idx=3*(j*1440+i)
    let v=0
    for(let k=0;k<3;k++)v+=Math.abs(a[idx+k]-b[idx+k])
    sum+=v
    if(v>10)changed++
    pixels++
  }
  return {mean:sum/(3*pixels),ratio:changed/pixels}
}
function sceneDifference(a,b){
  let sum=0,count=0
  for(let y=100;y<800;y+=4)for(let x=100;x<1340;x+=4){
    const i=(y*1440+x)*3
    for(let k=0;k<3;k++){sum+=Math.abs(a[i+k]-b[i+k]);count++}
  }
  return sum/count
}
async function freeze(page){
  const before=await page.evaluate(()=>Date.now())
  await page.clock.pauseAt(new Date(before+750))
  page.playPaused=true
}
async function testCover(cached){
  const {page,file,click,state,ready,scene,photo}=await session(cached,true)
  try{
    const mode=cached?'cached':'full'
    await file('打开工程',archive);await click('确认打开');await ready()
    const base=join(folder,mode+'-empty.png')
    await photo(base)
    const basePixels=raw(base),basePose=await state()
    await click('测量详情');await file('载入规则复测',join(folder,'occluder.json'));await click('收起详情')
    await page.getByRole('button',{name:'直走一次',exact:true}).waitFor()
    await freeze(page)
    await click('直走一次')
    const seen=new Set()
    let visiblePixel
    for(let i=0;i<110;i++){
      await page.clock.fastForward(50)
      const pose=await state()
      if(!pose.feet)continue
      const [x]=pose.feet
      const kind=Math.abs(x)<.065?'hidden':Math.abs(x-2.4)<.05?'visible':undefined
      if(kind&&!seen.has(kind)){
        seen.add(kind)
        const snap=join(folder,mode+'-'+kind+'.png')
        await photo(snap)
        assert.deepEqual(pose.camera,basePose.camera)
        const [u,v]=await scene.evaluate((canvas,feet)=>{
          const m=JSON.parse(canvas.dataset.camera).viewProjection
          const [x,y,z]=[feet[0],feet[1]+.95,feet[2]],w=x*m[3]+y*m[7]+z*m[11]+m[15]
          const rect=canvas.getBoundingClientRect()
          return [rect.x+rect.width*(.5+(x*m[0]+y*m[4]+z*m[8]+m[12])/w/2),rect.y+rect.height*(.5-(x*m[1]+y*m[5]+z*m[9]+m[13])/w/2)].map(Math.round)
        },pose.feet)
        const delta=difference(basePixels,raw(snap),u,v)
        console.log('cover',mode,kind,pose.feet,[u,v],delta)
        coverage.push({mode,kind,pose,pixel:[u,v],delta})
        await write('coverage.json',coverage)
        if(kind==='hidden')assert.ok(delta.mean<2,'角色躯干穿墙')
        else{assert.ok(delta.ratio>.20,'可见区未见人物');visiblePixel=[u,v]}
      }
      if(pose.travel==='arrived')break
    }
    assert.ok(seen.has('hidden')&&seen.has('visible'))
    await page.clock.fastForward(300)
    const savePose=async(kind)=>{
      const path=join(folder,mode+'-'+kind+'.png')
      await photo(path)
      const pixels=raw(path),pose=await state()
      const reference=cached?sceneDifference(pixels,raw(join(folder,'full-'+kind+'.png'))):0
      const record={mode,kind,pose,reference}
      coverage.push(record);await write('coverage.json',coverage)
      assert.ok(reference<2,'缓存与全量静景画面不一致 '+kind+' '+reference)
      return {pose,pixels}
    }
    const end=await savePose('vacated')
    const cleared=difference(basePixels,end.pixels,...visiblePixel)
    coverage.at(-1).vacated=cleared
    assert.ok(cleared.mean<2,'角色经过的位置留下残影')
    const turn=async()=>{await click('地图工具');await click('反向查看');await click('地图工具');await page.clock.fastForward(50)}
    await turn()
    const reversed=await savePose('turned')
    assert.notDeepEqual(reversed.pose.camera,end.pose.camera)
    await turn()
    const returned=await savePose('turned-back')
    assert.notDeepEqual(returned.pose.camera,reversed.pose.camera)
    await turn()
    const repeated=await savePose('turned-again')
    assert.deepEqual(repeated.pose.camera,reversed.pose.camera)
    const delta=sceneDifference(reversed.pixels,repeated.pixels)
    coverage.at(-1).restoredMean=delta
    assert.ok(delta<2,'转回机位后底图未还原')
    await file('打开工程',archive);await click('放弃');await page.clock.fastForward(100)
    const reset=await savePose('discarded')
    assert.equal(reset.pose.feet[0],-3,'放弃后从原起点再次试走')
    await write('coverage.json',coverage)
  }finally{await page.close()}
}
async function film(){
  const {page,click,state,photo}=await session('default',true,true)
  try{
    await click('确认修改')
    const direct=page.getByRole('button',{name:'直走一次',exact:true})
    await direct.waitFor({timeout:240000})
    assert.ok(await direct.isEnabled())
    console.log('采样就绪',await state())
    await freeze(page)
    let seq=0
    const moments=[]
    for(const [button,end] of [['直走一次','blocked'],['绕过去','arrived']]){
      await click(button)
      let done=false,linger=0
      const first=seq
      for(let i=0;i<280;i++){
        await page.clock.fastForward(50)
        const pose=await state()
        await photo(join(frames,String(seq).padStart(4,'0')+'.jpg'),true)
        moments.push({seq:seq++,input:button,feet:pose.feet,travel:pose.travel})
        if(pose.travel===end){
          done=true
          if(++linger===12)break
        }
      }
      assert.ok(done,button+' 未按预期完成')
      const moving=moments.slice(first).filter(f=>f.travel==='walking'&&f.feet)
      assert.ok(moving.length>15,button+' 缺少真实行走帧')
      const largestStep=Math.max(...moving.slice(1).map((f,i)=>Math.hypot(f.feet[0]-moving[i].feet[0],f.feet[2]-moving[i].feet[2])))
      assert.ok(largestStep>0&&largestStep<.10,'50 ms 足点采样间隔不连续 '+largestStep+' m')
    }
    await write('film.json',{fps:20,viewport:[1440,900],fixedDtSeconds:.05,renderer:software,moments})
    execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-n','-framerate','20','-i',join(frames,'%04d.jpg'),
      '-an','-pix_fmt','yuv420p','-c:v','libx264','-threads','2','-preset','veryfast','-crf','17','-movflags','+faststart',join(folder,'walk-cached.mp4')],{windowsHide:true})
    const {streams:[encoded]}=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries',
      'stream=width,height,nb_frames,avg_frame_rate,duration','-of','json',join(folder,'walk-cached.mp4')],{encoding:'utf8',windowsHide:true}))
    assert.equal(encoded.avg_frame_rate,'20/1');assert.equal(+encoded.nb_frames,seq);assert.equal(+encoded.duration,seq/20)
    console.log('film frames',seq)
  }catch(error){
    console.error('片段画面',await state(),await page.locator('body').innerText());await photo(join(folder,'film-failure.png'));throw error
  }finally{await page.close()}
}
try{
  const mode=process.argv[2]
  if(mode==='--full-speed')await recordPlay(false)
  if(!mode||['--bench-only','--speed-only'].includes(mode)){await recordPlay(true);await recordPlay(false)}
  if(!mode||['--cover-only','--bench-only'].includes(mode)){await createCover();await testCover(false);await testCover(true)}
  if(!mode||mode==='--film-only')await film()
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[])
  await write('verification.json',{mode:mode||'all',passed:true,browser:browser.version(),software,errors,outside})
  console.log('通过',folder)
}catch(error){
  await write('failure.json',{error:String(error),errors,outside,software});throw error
}finally{await browser.close();host.close()}
