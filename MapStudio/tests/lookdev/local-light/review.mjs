import assert from 'node:assert/strict'
import { access, copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { cpus, homedir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { unzipSync } from 'fflate'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { serve } from './serve.mjs'
import { record } from '../../record.mjs'

const documents=join(homedir(),'Documents','ZaojingReview')
const root=join(documents,'LocalLighting-20261212')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'take-'))
const legacy=process.env.LOCAL_LIGHT_OLD??join(documents,'dock-shift01','reopened.zaojing')
await access(legacy)
await copyFile(legacy,join(out,'dock-input.zaojing'))
process.env.TMP=process.env.TEMP=process.env.TMPDIR=out
const {server,url}=await serve()
const errors=[],records=[],measures=[]
let context,stop
const save=(name,obj)=>writeFile(join(out,name),JSON.stringify(obj,null,2))
const decode=d=>Buffer.from(d.slice(d.indexOf(',')+1),'base64')
const zipWorld=async file=>JSON.parse(Buffer.from(unzipSync(await readFile(file))['world.json']).toString())
try{
  context=await chromium.launchPersistentContext(join(out,'profile'),{headless:true,
    executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    viewport:{width:1184,height:780},deviceScaleFactor:1,acceptDownloads:true,downloadsPath:out,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking','--disable-background-timer-throttling','--disable-renderer-backgrounding','--no-first-run']})
  const page=context.pages()[0]
  page.setDefaultTimeout(180000)
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text().slice(0,500))}})
  await page.goto(url);await page.waitForFunction(()=>window.localStudy)
  const device=await page.evaluate(()=>{
    const v=window.localStudy.studio.viewport
    v.paused=true
    const gl=v.gl.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
    return {renderer:gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),version:gl.getParameter(gl.VERSION),width:gl.drawingBufferWidth,height:gl.drawingBufferHeight}
  })
  assert.match(device.renderer,/SwiftShader/i)
  await save('device.json',{...device,cpu:cpus()[0].model,browser:context.browser().version()})
  const action=async name=>{
    await page.locator('[data-action='+name+']').click()
    await page.waitForFunction(()=>!document.querySelector('#ll-prompt').disabled)
    console.log(name,await page.locator('#ll-status').textContent())
  }
  const world=()=>page.evaluate(()=>window.localStudy.studio.session.world)
  const preview=()=>page.evaluate(()=>window.localStudy.studio.session.preview?.world)
  const camera=async name=>{
    await page.getByRole('combobox',{name:'工程机位'}).selectOption({label:name})
    await page.evaluate(()=>window.localStudy.studio.viewport.draw())
  }
  const snap=async name=>{await page.screenshot({path:join(out,name+'.png')});records.push({name,time:Date.now()/1000})}
  const take=async(name,id)=>{
    const f=await page.evaluate(id=>window.localStudy.picture(id),id)
    await Promise.all([writeFile(join(out,name+'.png'),decode(f.beauty)),writeFile(join(out,name+'-mask.png'),decode(f.mask))])
    return f.view
  }
  const plan=async(text,required=true)=>{
    await page.locator('#ll-prompt').fill(text)
    const previous=await page.evaluate(()=>window.localStudy.studio.session.preview?.id)
    const provider=await page.locator('#ll-provider').inputValue()
    const model=provider==='model'?page.waitForResponse(r=>r.url().endsWith('/api/chat')).then(r=>r.json()):null
    const started=performance.now()
    await action('plan')
    const feedback=await page.locator('#ll-metrics').innerText()
    const status=await page.locator('#ll-status').innerText()
    const next=await page.evaluate(()=>window.localStudy.studio.session.preview?.id)
    const accepted=!!next&&next!==previous
    console.log(status,feedback)
    const response=model?await model:null
    measures.push({text,provider,status,feedback,accepted,wallSeconds:(performance.now()-started)/1000,
      ...(response?{model:response.model,modelPlan:response.plan}:{})})
    if(required)assert.ok(accepted,status)
    return accepted
  }
  const draw=async(id,mode)=>{
    await page.locator('#ll-mode').selectOption(mode)
    const rect=await page.evaluate(id=>window.localStudy.targetRect(id),id),box=await page.locator('#ll-canvas').boundingBox()
    const u=f=>box.x+box.width*(rect.left+(rect.right-rect.left)*f)
    const v=f=>box.y+box.height*(rect.top+(rect.bottom-rect.top)*f)
    const points=mode==='loop'?[[.17,.16],[.84,.16],[.91,.85],[.1,.85],[.17,.16]]:[[.5,.36],[.56,.48],[.48,.58]]
    await page.mouse.move(u(points[0][0]),v(points[0][1]));await page.mouse.down()
    for(const [x,y] of points.slice(1))await page.mouse.move(u(x),v(y),{steps:5})
    await page.mouse.up()
    return rect
  }
  const download=async name=>{
    const got=page.waitForEvent('download')
    await action('save');const file=join(out,name+'.zaojing')
    await (await got).saveAs(file);assert.deepEqual(await zipWorld(file),await world())
    return file
  }
  async function upload(file){
    await page.locator('input[type=file]').setInputFiles(file)
    await page.waitForFunction(()=>!document.querySelector('#ll-prompt').disabled)
    assert.deepEqual(await world(),await zipWorld(file))
  }
  async function compareCameras(prefix,id,names){
    for(const [i,name] of names.entries()){
      await camera(name);await action('before')
      const before=await take(prefix+'-'+i+'-before',id)
      await action('after')
      const after=await take(prefix+'-'+i+'-after',id)
      const components=v=>[...v.eye,...v.target,v.fov,v.aspect]
      const error=Math.max(...components(before).map((x,j)=>Math.abs(x-components(after)[j])))
      assert.ok(error<1e-9,'对照机位变化 '+error)
      records.push({name:prefix+'-'+i,view:before,maxCameraComponentChange:error})
    }
  }
  async function walk(){
    await action('walk')
    await page.locator('#ll-canvas').focus()
    await page.keyboard.down('KeyW');await page.waitForTimeout(1350);await page.keyboard.up('KeyW')
    const r=await page.locator('#ll-canvas').boundingBox()
    await page.mouse.move(r.x+r.width*.7,r.y+r.height*.55)
    await page.mouse.down();await page.mouse.move(r.x+r.width*.24,r.y+r.height*.55,{steps:13});await page.mouse.up()
    await page.waitForTimeout(340);await action('orbit')
  }
  console.log('证据目录',out)
  stop=await record(page,out,'gallery-edit')
  assert.equal((await world()).nodes.length,0);await snap('01-blank')
  await page.getByRole('button',{name:'搭建测试展廊'}).click()
  await page.waitForFunction(()=>document.querySelector('#ll-status').textContent.includes('搭建展廊'))
  assert.equal((await world()).nodes.length,0);await action('approve');await camera('石廊入口')
  const unlit=await world();await snap('02-gallery')
  await draw('figure','loop');await snap('03-painted')
  await plan('圈内稍微调亮，光色偏暖');assert.deepEqual(await world(),unlit);await snap('04-preview')
  await download('gallery-before')
  await plan('同一圈选的光稍微压暗',false);assert.deepEqual(await world(),unlit)
  await action('discard');assert.deepEqual(await world(),unlit)
  let brushTarget='figure'
  await draw(brushTarget,'brush')
  if(!await plan('把刷过的位置调亮，偏暖',false)){
    assert.deepEqual(await world(),unlit)
    brushTarget='sill';await draw(brushTarget,'brush');await plan('调亮笔刷经过的台座')
  }
  await compareCameras('gallery',brushTarget,['石廊入口','走近石像','从展廊回看'])
  await camera('石廊入口');await action('approve')
  const lit=await world();await download('gallery-lit')
  assert.deepEqual(lit.nodes.filter(n=>n.body.kind!=='light'),unlit.nodes)
  assert.ok(lit.nodes.some(n=>n.body.kind==='light'))
  await draw(brushTarget,'brush')
  if(!await plan('同一笔的光压暗一点',false)){
    await page.getByText('编辑灯具',{exact:true}).click()
    const input=page.locator('#ll-power')
    await input.fill(String(.55*Number(await input.inputValue())))
    await action('fixture');assert.ok(await preview())
    await page.getByText('编辑灯具',{exact:true}).click()
  }
  await snap('05-dimmer')
  await action('approve');await action('undo');assert.deepEqual(await preview(),lit);await action('approve')
  assert.deepEqual(await world(),lit);await snap('06-confirmed')
  await walk();await camera('石廊入口')
  await upload(join(out,'gallery-lit.zaojing'));await camera('石廊入口');assert.deepEqual(await world(),lit)
  await snap('07-reopened');await stop();stop=undefined
  stop=await record(page,out,'dock-edit')
  await upload(join(out,'dock-input.zaojing'));const old=await world()
  await page.locator('#ll-mode').selectOption('select');await action('clear');await camera('收发台交班');await snap('08-old')
  const id=old.nodes.find(n=>n.name==='收发台').id
  const oldRequest='把收发台调亮，稍微偏冷'
  if(process.env.LOCAL_LIGHT_TEST_MODEL==='1'){
    await page.locator('#ll-provider').selectOption('model')
    if(!await plan(oldRequest,false)){
      await page.locator('#ll-provider').selectOption('local')
      await plan(oldRequest)
    }
  }else await plan(oldRequest)
  await snap('09-old-preview')
  await compareCameras('dock',id,['收发台交班','等车的货','背海回收'])
  await camera('收发台交班');await action('approve')
  const revised=await world();assert.deepEqual(old.nodes.filter(n=>n.body.kind!=='light'),revised.nodes.filter(n=>n.body.kind!=='light'))
  assert.deepEqual(revised.sky,old.sky);assert.deepEqual(revised.terrain,old.terrain)
  const path=await download('dock-lit');await upload(path);await camera('收发台交班');await snap('10-dock-reopened')
  await walk();await stop();stop=undefined
  assert.deepEqual(errors,[])
  const tool=fileURLToPath(new URL('image-review.py',import.meta.url))
  execFileSync('python',[tool,out],{stdio:'inherit',windowsHide:true})
}catch(error){if(context){await context.pages()[0]?.screenshot({path:join(out,'failure.png')}).catch(()=>{})};throw error}
finally{
  await stop?.().catch(console.error)
  await Promise.all([save('steps.json',records),save('feedback.json',measures),save('errors.json',errors)])
  await context?.close();server.close();server.closeAllConnections();console.log(out)
}
