import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir,mkdtemp,readFile,writeFile,copyFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {chromium} from 'playwright-core'
import {strFromU8,unzipSync} from 'fflate'
import {start} from './serve.mjs'
import {capture} from './capture.mjs'

const root=join(homedir(),'Documents','ZaojingReview')
const output=resolve(process.env.PLAY_REVIEW||join(root,'play-scene-1212-b'))
await mkdir(output,{recursive:true})
const folder=await mkdtemp(join(output,'walk-'))
const fast=process.argv.includes('--quick')
const streetOnly=process.argv.includes('--street-only')
const existing=process.env.PLAY_OLD||join(root,'play-edit','town','blocked.zaojing')
const executablePath=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(path=>path&&existsSync(path))
assert.ok(executablePath,'请设置 ZAOJING_BROWSER 为本机浏览器路径')
const server=await start()
const launchArgs=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
  '--disable-background-timer-throttling','--disable-renderer-backgrounding']
const browser=await chromium.launch({executablePath,headless:true,args:launchArgs})
const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,acceptDownloads:true})
const page=await context.newPage()
const errors=[],unexpected=[],assets=new Set(),moments=[]
let started=Date.now(),gpu
console.log(folder)
page.setDefaultTimeout(240000)
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
page.on('response',r=>{
  if(r.url().startsWith(server.url+'data/'))assets.add(new URL(r.url()).pathname)
  if(r.status()>=400)errors.push(r.status()+' '+r.url())
})
await context.route('**/*',route=>{
  const url=route.request().url()
  if(url.startsWith(server.url)&&!url.startsWith(server.url+'api/')||url.startsWith('blob:')||url.startsWith('data:'))
    return route.continue()
  unexpected.push(url)
  return route.abort()
})
const scene=page.locator('canvas[aria-label="三维场景"]')
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const ready=()=>page.locator('canvas[data-ready="true"]').waitFor()
const traveller=state=>page.locator('.pl-trip[data-travel="'+state+'"]').waitFor({timeout:240000})
async function snapshot(name){
  await ready()
  await page.mouse.move(1,1)
  await page.waitForTimeout(fast?80:380)
  const view=await scene.evaluate(canvas=>({
    camera:JSON.parse(canvas.dataset.camera),feet:canvas.dataset.feet?JSON.parse(canvas.dataset.feet):null,
    travel:document.querySelector('.pl-trip').dataset.travel,
    message:document.querySelector('.pl-trip .pl-trip-text').textContent
  }))
  const tSeconds=(Date.now()-started)/1000
  const png=await page.screenshot({path:join(folder,name+'.png'),timeout:90000})
  const largestFlatArea=await page.evaluate(async src=>{
    const picture=new Image()
    picture.src='data:image/png;base64,'+src
    await picture.decode()
    const sampler=document.createElement('canvas');sampler.width=72;sampler.height=40
    const ctx=sampler.getContext('2d');ctx.drawImage(picture,picture.width*.08,picture.height*.14,picture.width*.84,picture.height*.70,0,0,72,40)
    const rgba=ctx.getImageData(0,0,72,40).data,counts=new Map()
    for(let i=0;i<rgba.length;i+=4){
      const key=(rgba[i]<<16)|(rgba[i+1]<<8)|rgba[i+2]
      counts.set(key,(counts.get(key)||0)+1)
    }
    return Math.max(...counts.values())/(72*40)
  },png.toString('base64'))
  if(Number(name.slice(0,2))>=2)assert.ok(largestFlatArea<.8,'实景图 '+name+' 有 '+(largestFlatArea*100).toFixed(1)+'% 同色，请检查角色背后的场景')
  const moment={name,tSeconds,...view,largestFlatArea}
  moments.push(moment)
  console.log(name,tSeconds.toFixed(1),view.travel,view.feet,view.message)
  return moment
}
async function worldClick(x,z,y=0){
  await ready()
  const point=await scene.evaluate((canvas,position)=>{
    const m=JSON.parse(canvas.dataset.camera).viewProjection
    const [x,y,z]=position
    const w=x*m[3]+y*m[7]+z*m[11]+m[15]
    const u=(x*m[0]+y*m[4]+z*m[8]+m[12])/w,v=(x*m[1]+y*m[5]+z*m[9]+m[13])/w
    const rect=canvas.getBoundingClientRect()
    const xy=[rect.left+(.5+u*.5)*rect.width,rect.top+(.5-v*.5)*rect.height]
    return {visible:w>0&&Math.abs(u)<1&&Math.abs(v)<1,x:xy[0],y:xy[1],hit:document.elementFromPoint(...xy)?.tagName}
  },[x,y,z])
  assert.ok(point.visible&&point.hit==='CANVAS','地面点击被裁剪或 UI 覆盖 '+JSON.stringify({x,z,point}))
  await page.mouse.click(point.x,point.y)
}
async function saved(which,name){
  const download=page.waitForEvent('download')
  await click(which)
  await (await download).saveAs(join(folder,name))
}
async function fileInput(name,file){
  const open=page.waitForEvent('filechooser')
  await click(name)
  await (await open).setFiles(file)
}
async function openProject(path){
  await fileInput('打开工程',path)
  assert.ok(await button('保存工程').isDisabled())
  await click('确认打开')
  await ready()
}
async function readWorld(file){
  return JSON.parse(strFromU8(unzipSync(await readFile(file),{filter:f=>f.name==='world.json'})['world.json']))
}
async function routeReport(name){
  const reopen=await button('测量详情').isVisible()
  if(reopen)await click('测量详情')
  await saved('下载规则与结果',name+'.json')
  if(reopen)await click('收起详情')
  return JSON.parse(await readFile(join(folder,name+'.json'),'utf8'))
}
async function refresh(){
  await page.goto(server.url)
  await ready()
  await button('体验街景').waitFor()
}
function near(actual,expected,tolerance=.05){
  const error=Math.hypot(actual[0]-expected[0],actual[2]-expected[2])
  assert.ok(error<=tolerance,'足点偏差 '+error+' m')
}
async function walk(kind,outcome){
  await click(kind)
  await traveller(outcome)
}

try{
  await page.goto(server.url+(streetOnly?'?example=preview':''))
  await ready()
  gpu=await scene.evaluate(canvas=>{
    const gl=canvas.getContext('webgl2'),ext=gl?.getExtension('WEBGL_debug_renderer_info')
    return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl?.getParameter(gl.RENDERER)
  })
  assert.match(gpu,/swiftshader/i)
  assert.ok(!(await page.getByText('中心最窄',{exact:true}).isVisible()))
  if(!streetOnly){
    await snapshot('00-empty')
    await click('地图工具')
    await click('放障碍物')
    await worldClick(0,0)
    await button('确认修改').waitFor()
    assert.ok(await button('保存工程').isDisabled())
    await click('确认修改')
    await worldClick(-5,0)
    await worldClick(5,0)
    await traveller('blocked')
    await snapshot('01-placed')
    await saved('保存工程','from-empty.zaojing')
    const emptyWorld=await readWorld(join(folder,'from-empty.zaojing'))
    assert.equal(emptyWorld.nodes.length,1)
    assert.equal(emptyWorld.nodes[0].body.kind,'shape')

    await refresh()
  }
  if(!streetOnly)await click('体验街景')
  await button('确认修改').waitFor()
  assert.ok(await button('保存工程').isDisabled())
  await click('确认修改')
  await traveller('blocked')
  await saved('保存工程','street.zaojing')
  const blocked=await routeReport('blocked')
  assert.equal(blocked.report.routes[0].directFailure?.blocker,'crate')
  assert.ok(blocked.report.routes[0].journey)
  await snapshot('02-street')
  const stop=fast?null:await capture(page,folder)
  started=Date.now()
  await scene.evaluate(canvas=>{
    const start=performance.now()
    const samples=[]
    const observer=new MutationObserver(()=>{
      if(!canvas.dataset.feet)return
      samples.push({seconds:(performance.now()-start)/1000,travel:canvas.dataset.travel,
        feet:JSON.parse(canvas.dataset.feet)})
    })
    observer.observe(canvas,{attributes:true,attributeFilter:['data-feet','data-travel']})
    window.stopFootTrace=()=>{observer.disconnect();return samples}
  })
  await walk('直走一次','blocked')
  const stopped=await snapshot('03-blocked')
  const stage=await scene.boundingBox(),viewport=page.viewportSize()
  assert.ok(Math.abs(stage.width-viewport.width)<2&&Math.abs(stage.height-viewport.height)<2,'三维场景应铺满视口')
  const visibleBody=await page.evaluate(()=>{
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),shown=[]
    while(walker.nextNode()){
      const node=walker.currentNode,p=node.parentElement
      if(!p||!(node.textContent||'').trim()||p.closest('.pl-sr,svg,script,style,[hidden]'))continue
      const range=document.createRange();range.selectNode(node)
      for(const r of range.getClientRects()){
        if(!r.width||!r.height)continue
        const x=r.left+r.width/2,y=r.top+r.height/2
        if(document.elementsFromPoint(x,y).some(el=>el===p||p.contains(el))){shown.push(node.textContent.trim());break}
      }
    }
    return shown
  })
  assert.deepEqual(visibleBody,[(await readWorld(join(folder,'street.zaojing'))).title])
  stopped.visibleText=visibleBody;stopped.viewport=viewport
  assert.match(stopped.message,/木箱/)
  assert.ok(stopped.feet[0]>-3&&stopped.feet[0]<0)
  await click('看挡路处')
  const close=await snapshot('04-close')
  await click('碰撞')
  const overlay=await snapshot('05-collision')
  assert.deepEqual(overlay.camera,close.camera)
  near(overlay.feet,close.feet,.0001)
  await click('场景')
  await page.getByTitle('聚焦两点').click()
  await walk('绕过去','arrived')
  const around=await snapshot('06-around')
  near(around.feet,[4,0,0])
  const fix=page.locator('.pl-trip').getByRole('button',{name:/预览移开/})
  await fix.click()
  await button('确认修改').waitFor()
  assert.ok(await button('保存工程').isDisabled())
  await walk('直走一次','arrived')
  const preview=await snapshot('07-preview')
  near(preview.feet,[4,0,0])
  await click('对照原版')
  assert.ok(await button('确认修改').isDisabled())
  await walk('直走一次','blocked')
  const original=await snapshot('08-original')
  assert.deepEqual(original.camera,preview.camera)
  near(original.feet,stopped.feet)
  await click('放弃')
  await saved('保存工程','discarded.zaojing')
  const before=await readWorld(join(folder,'street.zaojing'))
  assert.deepEqual(await readWorld(join(folder,'discarded.zaojing')),before)
  await fix.click()
  await click('确认修改')
  await walk('直走一次','arrived')
  near((await snapshot('09-confirmed')).feet,[4,0,0])
  const footTrace=await page.evaluate(()=>window.stopFootTrace())
  assert.ok(footTrace.length>10)
  await writeFile(join(folder,'motion.json'),JSON.stringify(footTrace))
  const video=stop?await stop():null
  await saved('保存工程','cleared.zaojing')
  const accepted=await routeReport('cleared')
  assert.equal(accepted.report.routes[0].directFailure,null)
  const after=await readWorld(join(folder,'cleared.zaojing'))
  assert.deepEqual(after.nodes.filter((n,i)=>JSON.stringify(n)!==JSON.stringify(before.nodes[i])).map(n=>n.id),['crate'])
  await refresh()
  await openProject(join(folder,'cleared.zaojing'))
  await click('测量详情')
  await fileInput('载入规则复测',join(folder,'cleared.json'))
  await click('收起详情')
  await page.getByTitle('聚焦两点').click()
  await walk('直走一次','arrived')
  near((await snapshot('10-reopened')).feet,[4,0,0])
  assert.deepEqual((await routeReport('reopened')).report,accepted.report)

  if(!streetOnly){
    await copyFile(existing,join(folder,'existing.zaojing'))
    await openProject(existing)
    await snapshot('11-market')
    // The road on the far bank is hidden behind the grove from this angle.
    // Select the two ground positions on the plan, then walk in the scene.
    await click('俯视图')
    const rect=await page.getByLabel('点选地图').boundingBox()
    const span=(await readWorld(existing)).terrain.span
    const pixels=Math.min(rect.width,rect.height)/span
    for(const x of [14,20])
      await page.mouse.click(rect.x+rect.width/2+x*pixels,rect.y+rect.height/2-6*pixels)
    await page.getByTitle('聚焦两点').click()
    await click('场景')
    await ready()
    await walk('直走一次','blocked')
    const post=await snapshot('12-post')
    assert.match(post.message,/木料桩/)
    await click('碰撞')
    const postDebug=await snapshot('13-post-collision')
    assert.deepEqual(postDebug.camera,post.camera)
    await click('场景')
    const report=await routeReport('market')
    assert.equal(report.report.routes[0].directFailure.reason,'obstacle')
    await walk('绕过去','arrived')
    near((await snapshot('14-post-arrived')).feet,report.report.routes[0].end)
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(unexpected,[])
  const result={gpu,browser:browser.version(),launchArgs,existing,exampleEntry:streetOnly?'?example=preview':'体验街景',
    streetNodes:before.nodes.length,errors,unexpected,assets:[...assets],moments,
    video:video&&{duration:video.durationSeconds,frames:video.encodedFrames,fps:video.fps,sourceHz:video.sourceHz}}
  await writeFile(join(folder,'player-review.json'),JSON.stringify(result,null,2))
  console.log('通过',folder,result.video)
}catch(error){
  console.log('失败',String(error),errors,unexpected)
  console.log(await page.locator('body').innerText({timeout:2000}).catch(()=>''))
  await page.screenshot({path:join(folder,'failure.png'),timeout:25000}).catch(()=>{})
  await writeFile(join(folder,'failure.json'),JSON.stringify({error:String(error),errors,unexpected,gpu,moments},null,2))
  throw error
}finally{await browser.close();server.close()}
