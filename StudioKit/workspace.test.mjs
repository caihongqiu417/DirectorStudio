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
  await page.goto(url)
  await page.waitForSelector('#cards .card')
  if(video)end=await record(page,out,'studio')
  await shot('00-home')
  await go('map')
  await active.locator('[data-ready=true]').waitFor()
  await shot('00a-blank')
  const clickMap=s=>active.getByText(s,{exact:true}).filter({visible:true}).first().click()
  await clickMap('画条路')
  await wait(550)
  const rect=await active.locator('main>canvas').boundingBox()
  const point=(x,y,steps=1)=>page.mouse.move(rect.x+rect.width*x,rect.y+rect.height*y,{steps})
  await point(.42,.64);await page.mouse.down()
  await point(.50,.47,15);await point(.61,.32,18)
  await page.mouse.up()
  await active.locator('[data-review]').waitFor({timeout:45000})
  await shot('00b-preview')
  await clickMap('原版');await shot('00c-compare')
  await clickMap('返回预览');await clickMap('确认修改')
  await active.locator('[data-ready=true]').waitFor()
  const emptyEdit=await download('road')
  assert.ok(emptyEdit.modules.map)
  await shot('00d-road')
  await page.click('#playNow')
  await page.waitForSelector('#game:visible, #message.error:visible',{timeout:95000})
  assert.ok(await page.locator('#game').isVisible(),await page.locator('#message').textContent())
  await shot('00e-visit')
  await page.keyboard.press('Escape');await ready('map')
  await page.click('header .home')
  await page.waitForSelector('#home:visible')
  await page.click('#demo');await shot('01-review');await confirm()
  await ready('map')
  await wait(1800);await shot('02-map')
  const catalog=await page.request.get(url+'studio/map/api/status')
  assert.equal((await catalog.json()).works?.length,6)
  await go('npc');await shot('03-npc')
  await active.locator('#play').click()
  await wait(video?4300:1000)
  await go('physics');await shot('04-physics')
  const input=active.locator('#value')
  const changed=(Number(await input.inputValue())+.02).toFixed(3)
  await input.fill(changed)
  await active.locator('#preview').click()
  await active.locator('#apply:enabled').waitFor({timeout:90000})
  await shot('05-preview')
  await page.click('#save')
  await page.waitForSelector('#message.error')
  assert.match(await page.innerText('#message'),/预览/)
  await active.locator('#apply').click()
  await wait(750)
  await active.locator('#play').click()
  await wait(video?4000:500)
  await page.click('#modes [data-id="timeline"]')
  await ready('timeline');await shot('06-timeline')
  await go('skill');await wait(1500);await shot('07-skill')
  const play=active.getByRole('button',{name:'播放',exact:true}).first()
  if(await play.isVisible()){await play.click();await wait(2800)}
  await page.click('#rename')
  await page.fill('input[name=title]','山路来信 · 联合排练')
  await confirm()
  const first=await download('combined')
  assert.deepEqual(Object.keys(first.modules).sort(),['map','npc','physics','skill'])
  assert.equal(JSON.parse(new TextDecoder().decode(first.timeline)).format,'cine/take@1')
  await shot('08-saved')
  await page.click('#more');await page.click('#fresh');await confirm()
  await ready('map')
  await page.setInputFiles('#file',join(out,'combined.directorproject'));await shot('09-open')
  await confirm();await ready('skill')
  await go('physics')
  assert.equal(+await active.locator('#value').inputValue(),+changed)
  const second=await download('reopened')
  assert.equal(first.title,second.title)
  for(const id of ['physics','skill','npc'])assert.deepEqual(second.modules[id],first.modules[id],id)
  assert.deepEqual(second.timeline,first.timeline)
  // The ZIP date changes when the editor re-archives a map. Verify all paths and every unpacked byte.
  const {unzipSync}=createRequire(new URL('../MapStudio/package.json',import.meta.url))('fflate')
  assert.deepEqual(unzipSync(second.modules.map),unzipSync(first.modules.map))
  await shot('10-reopened')
  if(end){const finish=end;end=null;await finish()}
  const invalid=writeProject(second);invalid[invalid.length-1]^=1
  await page.setInputFiles('#file',{name:'corrupt.directorproject',mimeType:'application/octet-stream',buffer:Buffer.from(invalid)})
  await page.waitForSelector('#message.error')
  assert.match(await page.innerText('#message'),/校验失败/)
  assert.equal(+await active.locator('#value').inputValue(),+changed)
  assert.deepEqual(errors,[])
  log('PASS',Object.keys(second.modules),second.timeline.length)
}catch(e){
  failed=e
  log(e.message.slice(0,650),e.stack?.split('\n').slice(-4))
  await shot('failed').catch(()=>{})
}finally{
  if(end)await end().catch(()=>{})
  await browser.close()
}
process.exit(failed?1:0)
