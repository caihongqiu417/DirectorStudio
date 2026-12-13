import {chromium} from 'playwright-core'
import {join,resolve} from 'node:path'
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {performance} from 'node:perf_hooks'
import assert from 'node:assert/strict'
import {unzipSync,strFromU8} from 'fflate'
import {serve} from '../../tools/packs/serve.mjs'

const root=resolve(process.argv[2]),out=join(root,process.argv[3]||'run')
mkdirSync(out,{recursive:true})
const {server,url}=await serve(root)
const executablePath=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
const browser=await chromium.launch({headless:true,executablePath,downloadsPath:out,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--no-first-run']})
const context=await browser.newContext({viewport:{width:1536,height:806},acceptDownloads:true})
const page=await context.newPage()
page.setDefaultTimeout(90000)
const errors=[],steps=[],start=performance.now()
const record=(what,more)=>{const seconds=+( (performance.now()-start)*.001).toFixed(3)
  steps.push({seconds,what,...more});console.log(seconds,what,more??'')}
const write=(name,obj)=>writeFileSync(join(out,name),JSON.stringify(obj,null,2))
page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
page.on('console',m=>{if(m.type()==='error'){console.log(m.text());errors.push(m.text())}})
const cdp=await context.newCDPSession(page)
const frames=[],dir=join(out,'live')
mkdirSync(dir,{recursive:true})
cdp.on('Page.screencastFrame',({sessionId,data,metadata})=>{
  cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
  writeFileSync(join(dir,frames.length+'.jpg'),Buffer.from(data,'base64'))
  frames.push(metadata.timestamp)
})
const ready=async()=>{
  await page.waitForSelector('body[data-ready=yes]')
  const error=await page.locator('#msg.error').count()
  if(error)throw Error(await page.locator('#msg').innerText())
}
const click=async selector=>{
  await page.locator(selector).click()
  await ready()
  record(selector,await page.evaluate(()=>window.review.state()))
}
const snap=async name=>page.screenshot({path:join(out,name+'.jpg'),quality:95})
const canvas=async name=>writeFileSync(join(out,name+'.jpg'),Buffer.from(await page.evaluate(()=>
  window.review.view.canvas.toDataURL('image/jpeg',.96).split(',')[1]),'base64'))
const save=async name=>{
  const waiting=page.waitForEvent('download')
  await click('#save')
  const target=join(out,name+'.zaojing')
  await (await waiting).saveAs(target)
  return read(target)
}
function read(file){
  const zip=unzipSync(readFileSync(file))
  const world=JSON.parse(strFromU8(zip['world.json']))
  assert.equal(Object.keys(zip).length,world.assets.length+world.boards.length+1)
  return world
}
async function open(file){
  await page.setInputFiles('#file',file)
  await ready()
  record('open',await page.evaluate(()=>window.review.state()))
}
const atlas=async side=>{
  const data=await page.locator('#shelf img').evaluateAll(imgs=>imgs.map(i=>[i.closest('button').dataset.key,i.src.split(',')[1]]))
  assert.equal(data.length,36)
  mkdirSync(join(out,'atlas'),{recursive:true})
  for(const [key,base64] of data)writeFileSync(join(out,'atlas',key+'-'+side+'.jpg'),Buffer.from(base64,'base64'))
}
try{
  await page.goto(url)
  await ready()
  const device=await page.evaluate(()=>window.review.view.info())
  record('GPU',{device,browser:browser.version()})
  assert.match(device,/SwiftShader/i)
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:85,maxWidth:1536,maxHeight:806})
  await snap('empty')
  await page.evaluate(()=>{
    window.resized=0
    window.watcher=new MutationObserver(()=>window.resized++)
    window.watcher.observe(document.querySelector('#view'),{attributes:true,attributeFilter:['width','height']})
  })
  await click('#load')
  await snap('import')
  await atlas('front')
  await click('#reverse')
  await atlas('back')
  const sizeChanges=await page.evaluate(()=>{window.watcher.disconnect();return window.resized})
  record('thumbnail canvas isolation',{sizeChanges})
  assert.equal(sizeChanges,0)
  await snap('reverse')
  await click('#compare')
  assert.ok(await page.isDisabled('#approve'))
  assert.ok(await page.isDisabled('#save'))
  await click('#discard')
  assert.deepEqual(await page.evaluate(()=>window.review.state()),{revision:0,assets:0,nodes:0,media:0,pending:false,original:false})
  await click('#load')
  await click('#approve')
  await click('#reverse')
  await click('#load')
  assert.match(await page.innerText('#msg'),/已有 36/)
  await page.fill('#query','工业 通行')
  assert.equal(await page.locator('#shelf button').count(),1)
  await click('[data-key="foundry-portal"]')
  await click('#place')
  await snap('one')
  await click('#discard')
  await page.fill('#query','')
  const library=await save('library')
  assert.equal(library.assets.length,36)
  for(const name of ['market','yard']){
    if(name==='yard')await open(join(out,'library.zaojing'))
    await click('#'+name)
    await snap(name+'-draft')
    await canvas(name+'-front')
    await click('#compare')
    await snap(name+'-original')
    await click('#compare')
    await click('#approve')
    const world=await save(name)
    assert.equal(world.assets.length,36)
    assert.ok(world.nodes.length>25)
    await open(join(out,name+'.zaojing'))
    for(const [title,suffix] of [['背面','rear'],['近看','near'],['里面','inside']]){
      await click('nav button:text-is("'+title+'")')
      await canvas(name+'-'+suffix)
    }
    const trip=await page.evaluate(()=>window.review.view.travel([0,0,6],-1.5,90))
    write(name+'-path.json',trip)
    record('travel '+name,{raw:trip.raw,at:trip.at})
    assert.ok(Math.abs(trip.at[2]+1.5)<.001)
    const roundtrip=await save(name+'-reopened')
    assert.deepEqual(roundtrip,world)
  }
  const previous=process.argv[4]
  if(previous){
    const before=read(previous)
    await open(previous)
    await page.selectOption('#pack','court')
    await click('#load')
    await click('#approve')
    await click('[data-key="court-arc"]')
    await page.fill('#z','-3')
    await click('#place')
    await click('#approve')
    await snap('existing')
    await page.evaluate(()=>window.review.view.move({eye:[0,1.55,1],target:[0,1.55,-3],aspect:16/9,fov:48}))
    await page.locator('#view').click({position:{x:425,y:338}})
    await page.waitForSelector('#edit:not([hidden])',{timeout:5000})
    await page.fill('#yaw','30')
    await click('#place')
    await snap('rotation')
    await click('#compare')
    await click('#compare')
    await click('#approve')
    const after=await save('extended')
    assert.deepEqual(after.nodes.slice(0,before.nodes.length),before.nodes)
    assert.deepEqual(after.assets.slice(0,before.assets.length),before.assets)
    assert.equal(after.nodes.length,before.nodes.length+1)
    assert.equal(after.assets.length,before.assets.length+12)
    assert.equal(after.nodes.at(-1).rotation[1],30)
  }
  assert.deepEqual(errors,[])
  record('passed')
}catch(e){
  console.error(e)
  await snap('failed').catch(()=>{})
  errors.push(String(e))
  process.exitCode=1
}finally{
  await cdp.send('Page.stopScreencast').catch(()=>{})
  write('review.json',{steps,errors,frames})
  await browser.close()
  server.close()
}
