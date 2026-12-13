import {chromium} from 'playwright-core'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {spawn,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as sleep} from 'node:timers/promises'
import {once} from 'node:events'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {studio,url} from './studio.mjs'

const dir=resolve(process.env.USERPROFILE,'Documents/SkillStudioDev/contrib/fxlab',process.argv[2]||'drawing')
const gpu=process.argv.includes('--gpu')
const loads=[]
async function quiet(){
  if(!gpu)return
  for(;;){
    const {stdout}=await promisify(execFile)('nvidia-smi',['--query-gpu=utilization.gpu','--format=csv,noheader,nounits'],{windowsHide:true})
    const load=Number(stdout)
    if(!Number.isFinite(load))throw Error('GPU load unavailable')
    loads.push(load)
    if(load<25)return
    await sleep(3500)
  }
}
const quick=process.argv.includes('--quick')
const ink=process.argv.includes('--ink')
const only=process.argv.find(v=>v==='spin'||v==='field')
await mkdir(dir,{recursive:true})
await quiet()
const server=await studio()
const errors=[],review={},edits={}
const browser=await chromium.launch({channel:'chrome',headless:true,args:gpu?['--use-angle=d3d11']:['--use-angle=swiftshader',
  '--enable-unsafe-swiftshader','--disable-accelerated-video-decode','--disable-background-timer-throttling']})
const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,acceptDownloads:true})
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
page.on('request',r=>{if(r.url().includes('/api/design'))errors.push('Unexpected request for a model')})
const b=name=>page.getByRole('button',{name,exact:true})
const click=name=>b(name).click()
const canvas=page.getByLabel('三维试验场',{exact:true})
const pen=page.locator('.studioSketchSurface')
const state=()=>page.evaluate(()=>window.review.state().data)
const stable=()=>page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true)))))
const project=async()=> (await state()).project
const snap=name=>page.screenshot({path:join(dir,name+'.jpg'),quality:94})
const log=()=>writeFile(join(dir,'report.json'),JSON.stringify({edits,review,errors,gpu,loads},null,2))
const ready=()=>page.waitForFunction(()=>window.review?.state().ready)
async function fresh(){
  await page.goto(url)
  await ready()
  if((await state()).high){
    await click('工作区布局')
    await page.getByLabel('高品质泛光').uncheck()
    await click('关闭设置')
  }
  if((await project()).skills.length){
    page.once('dialog',d=>d.accept())
    await click('新建空工程')
    await page.waitForFunction(()=>!window.review.state().data.project.skills.length)
    await ready()
  }
  assert.equal((await project()).skills.length,0)
  await stable()
}
async function pause(){
  if(await b('暂停').isVisible())await click('暂停')
  if(await pen.isVisible())await click('退出画笔')
  await stable()
}
async function seek(f){
  await pause()
  const scrub=page.getByLabel('回看进度')
  await scrub.press('Home')
  for(let j=0;j<f;j++)await scrub.press('ArrowRight')
  await stable()
}
async function paint(){
  if(!await pen.isVisible())await click('画一画')
  await pen.waitFor()
  await stable()
  const rect=await canvas.boundingBox()
  assert.deepEqual(await pen.boundingBox(),rect)
  return rect
}
async function draw(points){
  await page.mouse.move(...points[0])
  await page.mouse.down()
  for(const p of points.slice(1))await page.mouse.move(...p)
  await page.mouse.up()
  await stable()
}
const circle=(x,y,r)=>Array.from({length:51},(_,i)=>[x+Math.cos(i*Math.PI/25)*r,y+Math.sin(i*Math.PI/25)*r])
async function submit(name,text=''){
  const input=page.getByLabel('蓝图描述')
  await input.fill(text)
  await snap(name+'-gesture')
  if(await b('预览笔迹').isVisible())await click('预览笔迹')
  else await input.press('Enter')
  await stable()
  await b('采用').waitFor({timeout:12000})
  await pause()
  const p=await project()
  const {zone,area}=p.skills[0]
  const margins=zone?p.actors.slice(1).map(a=>{
    const d=Math.hypot(zone.x-a.pos.x,zone.z-a.pos.z)
    return {id:a.id,d,centerMargin:area-d,bodyMargin:area+a.radius-d}
  }):undefined
  edits[name]={text,project:p,margins}
  console.log(name,p.skills.map(s=>[s.id,s.zone,s.area,s.release,s.spin,s.propScale]),p.ink?.map(k=>k.part))
  await log()
  return p
}
async function reopen(name,expected){
  await click('采用')
  await b('采用').waitFor({state:'hidden'})
  const file=join(dir,name+'.skillproject')
  const [download]=await Promise.all([page.waitForEvent('download'),click('保存')])
  await download.saveAs(file)
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),expected)
  await page.reload()
  await ready()
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click('打开工程')])
  await chooser.setFiles(file)
  await page.waitForFunction(()=>window.review.state().data.project.skills.length>0)
  await ready()
  await pause()
  assert.deepEqual(await project(),expected)
  edits[name].reopened=true
}
const capture=i=>page.evaluate(i=>{
  const sample=window.review.sample(i)
  const {caster,tip}=window.review.sketch()
  return {jpeg:sample.image.split(',')[1],frame:sample.frame,caster,tip}
},i)
async function movie(name,frames,marked,camera='全身'){
  await pause()
  await click(camera)
  await stable()
  const fps=(await project()).fps
  const samples=quick?marked:Array.from({length:frames},(_,i)=>i)
  let pipe,exit
  if(!quick){
    pipe=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0',
      '-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-threads','3','-c:v','libx264','-preset','veryfast','-crf','15',
      '-pix_fmt','yuv420p','-movflags','+faststart',join(dir,name+'.mp4')],{windowsHide:true,stdio:['pipe','inherit','inherit']})
    exit=once(pipe,'exit')
  }
  const rect=await canvas.boundingBox(),rows={}
  await quiet()
  for(const i of samples){
    if(gpu)await sleep(75)
    if(gpu&&i>0&&i%60===0)await quiet()
    const {jpeg,frame,caster,tip}=await capture(i)
    const bytes=Buffer.from(jpeg,'base64')
    if(pipe&&!pipe.stdin.write(bytes))await once(pipe.stdin,'drain')
    if(marked.includes(i))await writeFile(join(dir,name+'-'+i+'.jpg'),bytes)
    const length=tip?Math.hypot((tip.x-caster.x)*rect.width,(tip.y-caster.y)*rect.height):null
    rows[i]={caster,tip,length,contacts:frame.contacts.map(c=>c.target),height:frame.motion?.map(m=>m.pos.y)}
  }
  if(pipe){pipe.stdin.end();assert.equal((await exit)[0],0)}
  review[name]={fps,end:frames-1,rows}
  console.log(name,marked.map(i=>[i,rows[i].height,rows[i].length]))
  await log()
  return rows
}
async function area(factor){
  await click('俯视')
  const {height}=await paint()
  const [a,c]=await page.evaluate(()=>[window.review.project(2),window.review.project(3)])
  const x=a[0]*.78+c[0]*.22,y=a[1]*.78+c[1]*.22+.03*height
  await draw(circle(x,y,factor*Math.hypot(c[0]-a[0],c[1]-a[1])))
}
async function field(){
  await fresh()
  if(ink){
    const empty=await project()
    await area(.84)
    const raw=await submit('field-ink')
    assert(raw.skills[0]?.showRange&&raw.skills[0]?.zone&&raw.ink[0].part==='area')
    await click('全身');await stable()
    await writeFile(join(dir,'field-ink-12.jpg'),Buffer.from((await capture(12)).jpeg,'base64'))
    await click('放弃');await stable()
    assert.deepEqual(await project(),empty)
  }
  await area(.84)
  const big=await submit('field-wide','蓄力的时候就亮这块，蓄完让里面的人飞一点')
  assert(big.skills[0]?.showRange&&big.skills[0]?.zone)
  const sample=async(name,p,count,cam='全身')=>{
    const s=p.skills[0],age=p.graph.behaviors[p.skills[1].id].duration
    const beat=Math.ceil(s.release*p.fps-1e-8),peak=Math.round((s.release+.5*age)*p.fps)
    const rows=await movie(name,Math.ceil((s.duration+s.release+.42)*p.fps),[12,beat-1,beat,peak,peak+14],cam)
    assert.equal(rows[beat-1].contacts.length,0)
    assert.deepEqual(rows[beat].contacts,count===2?[2,3]:[2])
    assert.equal(rows[peak].height.filter(y=>y>.05).length,count)
    if(count===1)assert(Object.values(rows).every(r=>r.height[2]===0))
  }
  await sample('field-wide',big,2)
  await area(.40)
  const small=await submit('field-small')
  assert(small.skills[0].area<big.skills[0].area)
  assert(edits['field-wide'].margins.every(m=>m.centerMargin>0))
  assert(edits['field-small'].margins[0].centerMargin>0)
  assert(edits['field-small'].margins[1].bodyMargin<0)
  assert.deepEqual(small.graph,big.graph)
  assert.equal(small.ink[0].skillId,big.ink[0].skillId)
  await sample('field-small',small,1)
  const short=await submit('field-short','蓄力太久了')
  assert(short.skills[0].release<small.skills[0].release)
  const compare=structuredClone(short)
  compare.skills[0].release=small.skills[0].release
  assert.deepEqual(compare,small)
  await reopen('field-short',short)
  await sample('field-short',short,1)
  await sample('field-back',short,1,'反面')
  if(!quick){
    await sample('field-film',short,1,'演出')
    await click('显示特效')
    try{await sample('field-clean',short,1)}finally{await click('显示特效')}
  }
  await area(.87)
  const wider=await submit('field-undo')
  assert(wider.skills[0].area>short.skills[0].area)
  await click('放弃')
  await stable()
  assert.deepEqual(await project(),short)
}
async function spin(){
  await fresh()
  await click('全身')
  if(ink){
    const empty=await project()
    await paint()
    const [cx,cy]=await page.evaluate(()=>window.review.project(1))
    await draw(circle(cx,cy,75))
    const raw=await submit('spin-ink')
    assert(raw.skills[0]?.spin&&raw.ink[0].part==='spin')
    await writeFile(join(dir,'spin-ink-30.jpg'),Buffer.from((await capture(30)).jpeg,'base64'))
    await click('放弃');await stable()
    assert.deepEqual(await project(),empty)
  }
  await paint()
  const [x,y]=await page.evaluate(()=>window.review.project(1))
  await draw(circle(x,y,75))
  const base=await submit('spin-base','我想这么转')
  assert(base.skills[0].spin)
  const fast=await submit('spin-fast','想要速度更快')
  assert(fast.skills[0].spin>base.skills[0].spin)
  const original=structuredClone(fast)
  original.skills[0].spin=base.skills[0].spin
  assert.deepEqual(original,base)
  await reopen('spin-fast',fast)
  const samples=[5,22,30,43,54,66,80]
  const before=await movie('spin-fast',100,samples)
  const f=[22,30,43,54,66].sort((a,b)=>before[b].length-before[a].length)[0]
  const gesture=async(name,text,previous=fast)=>{
    await seek(f)
    const rect=await paint()
    const {tip,caster}=await page.evaluate(()=>window.review.sketch())
    const x=rect.x+caster.x*rect.width,y=rect.y+caster.y*rect.height
    const dx=(tip.x-caster.x)*rect.width,dy=(tip.y-caster.y)*rect.height
    const point=(u,v=0)=>[x+dx*u-dy*v,y+dy*u+dx*v]
    const center=point(.94)
    await draw(circle(center[0],center[1],Math.max(22,Math.hypot(dx,dy)*.24)))
    await draw([point(.66,.08),point(1.29,.1),point(1.55),point(1.29,-.1),point(.66,-.08)])
    const next=await submit(name,text)
    const item=next.ink.find(k=>k.part==='prop')
    assert(item&&item.strokes.length===2)
    assert(next.skills[0].propScale>previous.skills[0].propScale)
    if(ink){
      await seek(f)
      const frame=await capture(f)
      await writeFile(join(dir,name+'-preview-'+f+'.jpg'),Buffer.from(frame.jpeg,'base64'))
    }
    const reverted=structuredClone(next)
    reverted.ink=previous.ink;reverted.skills[0].propScale=previous.skills[0].propScale
    assert.deepEqual(reverted,previous)
    return next
  }
  const painted=await gesture('spin-preview','')
  await click('放弃');await stable()
  assert.deepEqual(await project(),fast)
  const bigger=await gesture('spin-larger','这把再大点')
  assert.equal(painted.skills[0].propScale,bigger.skills[0].propScale)
  await reopen('spin-larger',bigger)
  const after=await movie('spin-larger',100,samples)
  assert(after[f].length>before[f].length)
  for(const i of Object.keys(after)){
    assert.deepEqual(before[i].caster,after[i].caster)
    assert.deepEqual(before[i].contacts,after[i].contacts)
  }
  for(const i of [5,80])assert.deepEqual(before[i].tip,after[i].tip)
  edits['spin-larger'].measured={f,before:before[f].length,after:after[f].length}
  if(ink){
    const next=await gesture('spin-redraw','',bigger)
    assert.equal(next.ink.filter(k=>k.part==='prop').length,1)
    await click('放弃');await stable()
    assert.deepEqual(await project(),bigger)
  }
  await movie('spin-back',100,samples,'反面')
  if(!quick){
    await movie('spin-film',100,samples,'演出')
    await click('显示特效')
    try{await movie('spin-clean',100,samples)}finally{await click('显示特效')}
  }
}
try{
  if(only!=='spin')await field()
  if(only!=='field')await spin()
  assert.deepEqual(errors,[])
}catch(e){
  console.error((await page.locator('body').innerText()).slice(-670))
  await snap('failed')
  throw e
}finally{
  await log();await browser.close();server.close()
}
