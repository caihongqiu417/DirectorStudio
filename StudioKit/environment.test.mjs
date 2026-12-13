/** Browser integration test against the same launcher and native files as end users. */
import {createRequire} from 'node:module'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {readProject,writeProject} from './sdk/project.mjs'
import {record} from '../MapStudio/tests/record.mjs'
const {chromium}=createRequire(new URL('../MapStudio/package.json',import.meta.url))('playwright-core')
const out=resolve(process.argv[2]),video=process.env.RECORD==='1'
const root=process.env.STUDIO_ROOT||fileURLToPath(new URL('..',import.meta.url))
await mkdir(out,{recursive:true})
const log=console.log
let url
console.log=(text,...args)=>{if(String(text).startsWith('DIRECTOR_READY '))url=text.split(' ')[1];log(text,...args)}
process.argv.push('--no-browser')
await import(pathToFileURL(join(root,'StudioKit/launch.mjs')).href)
const browser=await chromium.launch({executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--disable-background-timer-throttling']})
const page=await browser.newPage({viewport:{width:1600,height:960},acceptDownloads:true})
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);log(e.message)})
page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('/favicon.ico')){errors.push(r.status()+' '+r.url());log(errors.at(-1))}})
page.on('console',m=>{if(m.type()==='error')log(m.text().slice(0,320))})
const wait=ms=>page.waitForTimeout(ms)
let end
const steps=[]
async function shot(name){
  await wait(video?1350:450)
  await page.screenshot({path:join(out,name+'.jpg'),quality:90})
  steps.push([name,Date.now()]);log(name)
  await writeFile(join(out,'steps.json'),JSON.stringify(steps))
}
async function ready(id){
  await page.waitForFunction(key=>document.querySelector('iframe.active')?.dataset.id===key&&!document.querySelector('#deck').inert||!!document.querySelector('#message.error:not([hidden])'),id,{timeout:150000})
  if(await page.locator('#message.error').isVisible())throw Error(await page.locator('#message').innerText())
}
async function go(id){
  await page.locator('nav [data-page="'+id+'"]').click()
  await ready(id)
}
async function download(name){
  const [d]=await Promise.all([page.waitForEvent('download',{timeout:40000}),page.click('#save')])
  const path=join(out,name+'.directorproject')
  await d.saveAs(path)
  return readProject(await readFile(path))
}
const active=page.frameLocator('iframe.active')
async function confirm(){await page.click('#confirm .primary')}
let failed
try{
  if(video)await page.addInitScript(()=>{
    // Tap only the generated audio of this viewport. No microphone or desktop capture.
    const connect=AudioNode.prototype.connect
    AudioNode.prototype.connect=function(destination,...args){
      if(destination===this.context.destination&&!window.capture){
        const out=this.context.createMediaStreamDestination(),parts=[]
        connect.call(this,out)
        const recorder=new MediaRecorder(out.stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:160000})
        recorder.ondataavailable=e=>parts.push(e.data)
        recorder.start(500)
        window.capture={start:Date.now(),finish:()=>new Promise(resolve=>{
          recorder.onstop=()=>{
            const reader=new FileReader()
            reader.onload=()=>resolve({start:window.capture.start,src:reader.result.split(',')[1]})
            reader.readAsDataURL(new Blob(parts))
          }
          recorder.stop()
        })}
      }
      return connect.call(this,destination,...args)
    }
  })
  await page.goto(url)
  await page.waitForSelector('#cards .card')
  if(video)end=await record(page,out,'studio')
  await shot('00-home')
  const game=page.locator('#game')
  const info=async()=>log(await game.evaluate(el=>({...el.dataset,tag:el.querySelector('#tag').textContent})))
  const playReady=async()=>{
    await page.waitForSelector('#game:visible, #message.error:visible',{timeout:95000})
    if(!await game.isVisible())throw Error(await page.locator('#message').innerText())
    await info()
  }
  const press=key=>page.keyboard.press(key)
  await page.click('#adventure')
  await playReady()
  await shot('01-hill')
  const label=()=>game.getAttribute('data-material')
  const tick=async n=>{
    const start=Number(await game.getAttribute('data-frame'))
    await page.waitForFunction(goal=>Number(document.querySelector('#game').dataset.frame)>=goal,start+n)
  }
  const hold=async(key,n,fast=false)=>{
    if(fast)await page.keyboard.down('Shift')
    await page.keyboard.down(key);await tick(n)
    await page.keyboard.up(key)
    if(fast)await page.keyboard.up('Shift')
  }
  const panel=page.locator('#interactionPanel')
  const open=async()=>{await press('g');await panel.waitFor({state:'visible'})}
  const weather=key=>panel.locator('[data-weather="'+key+'"]').click()
  const preview=async()=>{
    await page.click('#interactionPreview');await panel.waitFor({state:'hidden'})
    await page.waitForSelector('#environmentPreview:visible');await tick(10)
  }
  await hold('d',64,true)
  await info();await shot('02-grass')
  await press('f')
  await page.waitForSelector('#game[data-grounded=false]')
  await tick(13)
  await page.screenshot({path:join(out,'03-jump.jpg')})
  await page.waitForSelector('#game[data-grounded=true]')
  await shot('04-land')
  await open()
  await weather('wind')
  await panel.locator('[name=speed]').focus()
  await press('Home')
  for(let n=0;n<4;n++)await press('PageUp')
  await shot('05-panel')
  await preview()
  await hold('s',39,true)
  await shot('06-gust')
  await open();await weather('rain')
  await panel.locator('[name=surface]').selectOption('soil')
  await preview()
  await hold('a',45)
  await info();await shot('07-rain')
  await page.click('#undoEnvironment')
  await tick(6)
  await open();await weather('snow')
  await panel.locator('[name=surface]').selectOption('auto')
  await preview()
  await page.mouse.move(804,366);await page.mouse.down()
  await page.mouse.move(804,483,{steps:14});await page.mouse.up()
  await hold('s',95,true)
  await tick(14)
  await info();await shot('08-trail')
  assert.equal(await label(),'snow')
  assert.ok(Number(await game.getAttribute('data-prints'))>2)
  await page.click('#undoEnvironment')
  await tick(8)
  assert.notEqual(await label(),'snow')
  await press('r');await tick(45)
  await hold('d',45)
  await open()
  await page.click('#ipHere')
  await weather('clear')
  await page.click('#ipRulesTab');await page.click('#ipAdd')
  const rule=key=>page.locator('#ipList [name='+key+']').first()
  await rule('when').selectOption('cast')
  if(video)await wait(700)
  await rule('on').selectOption('any')
  await rule('skillId').selectOption({index:1})
  await rule('effect').selectOption('ice')
  if(video)await wait(700)
  await rule('radius').fill('3.6');await rule('duration').fill('8')
  await shot('09-rule')
  await preview();await press('1')
  await page.waitForSelector('#game[data-material=ice]',{timeout:8500})
  await info();await shot('10-freeze')
  await hold('s',36,true)
  const start=Number(await game.getAttribute('data-meters'))
  await tick(13)
  assert.ok(Number(await game.getAttribute('data-meters'))>start+.04)
  await page.click('#approveEnvironment')
  await shot('11-adopt')
  if(video){
    const audio=await page.frameLocator('iframe.active').locator('body').evaluate(()=>window.capture?.finish())
    assert.ok(audio?.src)
    await writeFile(join(out,'environment.webm'),Buffer.from(audio.src,'base64'))
    await writeFile(join(out,'audio-start.json'),JSON.stringify({start:audio.start}))
  }
  await press('Escape');await ready('map')
  const stored=await download('Environment')
  const config=JSON.parse(new TextDecoder().decode(stored.environment))
  assert.equal(config.rules.length,1)
  assert.equal(config.rules[0].effect,'ice')
  assert.equal(config.rules[0].radius,3.6)
  assert.ok(config.spawn.worldId)
  assert.equal(config.procedural,true)
  await page.setInputFiles('#file',join(out,'Environment.directorproject'))
  await shot('12-open');await confirm();await ready('map')
  await press('F5');await playReady()
  await open();await page.click('#ipRulesTab')
  assert.equal(await page.locator('#ipList details').count(),1)
  await shot('13-loaded')
  await press('Escape');await tick(36)
  await press('1')
  await page.waitForSelector('#game[data-material=ice]',{timeout:8500})
  await info();await shot('14-repeat')
  await tick(505)
  assert.notEqual(await label(),'ice')
  await shot('15-thaw')
  await press('Escape');await ready('map')
  const again=await download('Reopened')
  assert.deepEqual(again.environment,stored.environment)
  if(end){const finish=end;end=null;await finish()}
  assert.deepEqual(errors,[])
  log('PASS environment')
}catch(e){
  failed=e
  log(e.message.slice(0,650),e.stack?.split('\n').slice(-4))
  await shot('failed').catch(()=>{})
}finally{
  if(end)await end().catch(()=>{})
  await browser.close()
}
process.exit(failed?1:0)
