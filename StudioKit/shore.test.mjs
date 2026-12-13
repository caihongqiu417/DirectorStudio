/**
 * node StudioKit/shore.test.mjs <output-folder>
 * Set RECORD=1 to capture the real player viewport and its Web Audio mix.
 * The source map and original template stay untouched.
 */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {record} from '../MapStudio/tests/record.mjs'
import {readProject,writeProject,previewProject} from './sdk/project.mjs'
import {readWorld,compile,walk} from '../MapStudio/dist/sdk/index.js'

const out=resolve(process.argv[2]),video=process.env.RECORD==='1'
await mkdir(out,{recursive:true})
const load=createRequire(new URL('../MapStudio/package.json',import.meta.url))
const {chromium}=load('playwright-core')
const {zipSync,unzipSync,strToU8,strFromU8}=load('fflate')
const base=fileURLToPath(new URL('.',import.meta.url))
const files=unzipSync(await readFile(join(base,'gallery/bay.zaojing')))
const world=JSON.parse(strFromU8(files['world.json']))
// Edit the bay's shelf, keeping the deep water beyond the pier and the island above it.
const shelf=world.nodes.find(n=>n.id==='shelf')
const offshore=structuredClone(shelf)
offshore.id='outer-bay';offshore.name='湾外深水'
offshore.body.area=[[-47,17],[47,17],[47,43],[-47,43]]
world.nodes.splice(world.nodes.indexOf(shelf)+1,0,offshore)
shelf.name='退潮时的浅滩'
shelf.body.amount=-1.01
shelf.body.fade=2.7
for(const n of world.nodes){
 if(n.id.startsWith('stones')&&n.position[0]>6&&n.position[0]<17)n.visible=false
 if(n.id==='light4')n.position[0]=7.1
}
world.title='听潮湾 · 浅滩试走'
world.id='tide-shore-731'
const spawn={x:8.5,z:8.5,yaw:1.09,worldId:world.id}
const site=compile(readWorld(world))
const a=spawn.yaw-.38
const route=Array.from({length:17},(_,i)=>{
  const d=i*.5
  const [x,y,z]=walk(site,[spawn.x,site.ground.floor([spawn.x,spawn.z],0,.48),spawn.z],
    Math.sin(a)*d,Math.cos(a)*d,.28,.48,{wade:1e4,drop:1e4})
  assert.ok(Math.abs(Math.hypot(x-spawn.x,z-spawn.z)-d)<1e-4)
  return {d,x,y,z,depth:Math.max(0,site.ground.waterAt([x,z])-y)}
})
assert.equal(route[0].depth,0)
assert.ok(route.at(-1).depth>.3&&route.at(-1).depth<.4)
files['world.json']=strToU8(JSON.stringify(world))
const map=zipSync(files,{level:3})
const previous=readProject(await readFile(join(base,'showcase/Mountain.directorproject')))
const config={spawn,weather:'clear',speed:2.2,angle:70,volume:.85,surface:'auto',rules:[]}
const source=previewProject(previous,{active:'map',title:world.title,modules:{map},environment:strToU8(JSON.stringify(config))})
const initial=join(out,'Source.directorproject')
await writeFile(initial,writeProject(source))
await writeFile(join(out,'shoreline.json'),JSON.stringify({world:world.id,spawn,route},null,2))

let url
const log=console.log
console.log=(text,...args)=>{if(String(text).startsWith('DIRECTOR_READY '))url=text.split(' ')[1];log(text,...args)}
process.argv.push('--no-browser','--play',initial)
await import('./launch.mjs')
const browser=await chromium.launch({
  ...(process.env.ZAOJING_BROWSER?{executablePath:process.env.ZAOJING_BROWSER}:{channel:'chrome'}),
  headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--disable-background-timer-throttling']
})
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
page.setDefaultTimeout(25000)
const errors=[],steps=[]
page.on('pageerror',e=>{errors.push(e.message);log(e.message)})
page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('/favicon.ico'))errors.push(r.status()+' '+r.url())})
const game=page.locator('#game')
const wait=ms=>page.waitForTimeout(ms)
const press=key=>page.keyboard.press(key)
const inspect=()=>game.evaluate(el=>({...el.dataset,info:document.querySelector('#environmentInfo').textContent}))
const tick=async n=>{
  const start=Number((await inspect()).frame)
  await page.waitForFunction(goal=>Number(document.querySelector('#game').dataset.frame)>=goal,start+n)
}
const marker=async name=>{
  const state={name,t:Date.now(),...await inspect()}
  log(name,state.material,state.meters,'m',state.frame,'f',state.zones,'zones',state.info)
  steps.push(state)
  await writeFile(join(out,'steps.json'),JSON.stringify(steps,null,2))
  if(!video)await page.screenshot({path:join(out,name+'.jpg'),quality:91})
  return state
}
const ready=async()=>{
  await page.waitForSelector('#game:visible, #message.error:visible',{timeout:130000})
  if(!await game.isVisible())throw Error(await page.locator('#message').innerText())
  await tick(8)
}
const walkTo=async(key,meters)=>{
  await page.keyboard.down(key)
  try{
    await page.waitForFunction(goal=>Number(document.querySelector('#game').dataset.meters)>=goal,meters,{timeout:12000})
  }finally{await page.keyboard.up(key)}
}
let end,failed
try{
  if(video)await page.addInitScript(()=>{
    // Copy the viewport's own generated sounds to an encoder. Never tap a microphone.
    const connect=AudioNode.prototype.connect
    AudioNode.prototype.connect=function(destination,...args){
      if(destination===this.context.destination&&window.shoreAudio?.context!==this.context){
        const bus=this.context.createMediaStreamDestination(),chunks=[]
        connect.call(this,bus)
        const capture=new MediaRecorder(bus.stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:160000})
        capture.ondataavailable=e=>chunks.push(e.data)
        capture.start(250)
        window.shoreAudio={context:this.context,start:Date.now(),finish:()=>new Promise(resolve=>{
          capture.onstop=()=>{
            const reader=new FileReader()
            reader.onload=()=>resolve({start:window.shoreAudio.start,src:reader.result.split(',')[1]})
            reader.readAsDataURL(new Blob(chunks))
          }
          capture.stop()
        })}
      }
      return connect.call(this,destination,...args)
    }
  })
  await page.goto(url)
  await ready()
  await marker('00-landing')
  // Author the response through the workbench, adopt it, then save in the normal UI.
  await page.click('#nature')
  await page.click('#ipRulesTab')
  await page.click('#ipAdd')
  const rule=name=>page.locator('#ipList [name='+name+']').first()
  await rule('when').selectOption('cast')
  await rule('on').selectOption('water')
  await rule('skillId').selectOption({index:1})
  await rule('effect').selectOption('wave')
  await rule('strength').fill('2.3')
  await rule('radius').fill('2.6')
  await rule('duration').fill('2.75')
  await page.screenshot({path:join(out,'rule.jpg'),quality:91})
  await page.click('#interactionPreview')
  await page.click('#approveEnvironment')
  await press('Escape')
  await page.waitForSelector('iframe.active[data-id=map]')
  const [file]=await Promise.all([page.waitForEvent('download'),page.click('#save')])
  const path=join(out,'Shore.directorproject')
  await file.saveAs(path)
  const saved=readProject(await readFile(path))
  const adopted=JSON.parse(strFromU8(saved.environment))
  assert.equal(adopted.rules[0].effect,'wave')
  assert.equal(adopted.rules[0].on,'water')
  assert.ok(adopted.rules[0].skillId)
  assert.equal(adopted.spawn.worldId,world.id)
  await writeFile(join(out,'Shore.zaojing'),saved.modules.map)
  await page.click('#playNow')
  await ready()
  await press('q')
  await tick(50)
  if(video)end=await record(page,out,'viewport')
  await wait(750)
  assert.notEqual((await marker('01-shore')).material,'water')
  await walkTo('w',3.18)
  await tick(10)
  assert.equal((await marker('02-sand')).material,'sand')
  await walkTo('w',6.65)
  await tick(12)
  const wet=await marker('03-water')
  assert.equal(wet.material,'water')
  assert.equal(wet.grounded,'true')
  await page.mouse.move(710,330)
  await page.mouse.down()
  await page.mouse.move(710,388,{steps:16})
  await page.mouse.up()
  await press('1')
  await page.waitForSelector('#game:not([data-cast=""])')
  await page.waitForFunction(()=>Number(document.querySelector('#game').dataset.zones)>0,null,{timeout:7000})
  const cast=await marker('04-splash')
  assert.equal(cast.material,'water')
  assert.equal(cast.hits,'0')
  await page.waitForFunction(()=>!document.querySelector('#game').dataset.cast)
  await tick(15)
  await marker('05-ripple')
  await page.keyboard.down('ArrowLeft')
  await tick(80)
  await page.keyboard.up('ArrowLeft')
  const after=await marker('05-wading')
  await walkTo('w',Number(after.meters)+5.25)
  await tick(18)
  const dry=await marker('06-bank')
  assert.notEqual(dry.material,'water')
  assert.equal(dry.grounded,'true')
  await wait(750)
  if(end){
    const finish=end;end=null
    const sound=await page.frameLocator('iframe.active').locator('body').evaluate(()=>window.shoreAudio?.finish())
    assert.ok(sound?.src?.length>16000,'The current play session did not deliver a full audio mix')
    const opus=join(out,'shore.webm')
    await writeFile(opus,Buffer.from(sound.src,'base64'))
    await finish()
    const timing=JSON.parse(await readFile(join(out,'viewport-time.json')))
    const shift=timing.frames[0].t-sound.start/1000
    await writeFile(join(out,'audio.json'),JSON.stringify({start:sound.start,shift}))
    execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-i',join(out,'viewport.mp4'),
      '-ss',String(Math.max(0,shift)),'-i',opus,'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','160k',
      '-af','apad','-shortest','-movflags','+faststart',join(out,'Shore.mp4')],{windowsHide:true})
    log('Source Hz',timing.sourceHz,'duration',timing.duration)
  }
  assert.deepEqual(errors,[])
  log('PASS shore')
}catch(e){
  failed=e
  log(e,errors)
  await marker('failed').catch(()=>{})
  await page.screenshot({path:join(out,'failed.png')}).catch(()=>{})
}finally{
  if(end)await end().catch(()=>{})
  await browser.close()
}
process.exit(failed?1:0)
