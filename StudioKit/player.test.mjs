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
  const game=page.locator('#game')
  const info=async()=>log(await game.evaluate(el=>({...el.dataset,tag:el.querySelector('#tag').textContent})))
  const playReady=async()=>{
    await page.waitForSelector('#game:visible, #message.error:visible',{timeout:95000})
    if(!await game.isVisible())throw Error(await page.locator('#message').innerText())
    await info()
  }
  const press=key=>page.keyboard.press(key)
  const cast=async key=>{
    await press(key)
    await wait(410);await info()
    await page.waitForFunction(()=>!document.querySelector('#game').dataset.cast)
  }
  await page.click('#adventure')
  await playReady()
  await shot('01-hill')
  await press('e')
  await shot('02-talk')
  if(video){await wait(2280);await press('e');await shot('02b-answer');await wait(1050)}
  await press('1')
  await wait(370)
  await page.screenshot({path:join(out,'03-impact.jpg')})
  await shot('04-response');await info()
  assert.equal(await game.getAttribute('data-hits'),'1')
  assert.ok(Number(await game.getAttribute('data-travel'))>.1)
  await page.keyboard.down('w');await wait(565);await page.keyboard.up('w')
  await info()
  await cast('2')
  await page.waitForSelector('#result:visible',{timeout:5500})
  await shot('05-win')
  await page.click('#again')
  await press('Tab')
  await shot('06-swap')
  await info()
  await press('q')
  await page.keyboard.down('ArrowRight');await wait(1720);await page.keyboard.up('ArrowRight')
  await cast('1');await shot('07-miss')
  assert.equal(await game.getAttribute('data-hits'),'0')
  await press('Escape')
  await ready('map')
  await shot('08-edit')
  await go('skill');await shot('09-skill')
  await active.getByRole('button',{name:'展开第1段蓝图',exact:true}).click()
  await active.getByRole('button',{name:'近战范围节点',exact:true}).click()
  const area=active.locator('[data-skill-parts]').getByLabel('近战范围',{exact:true})
  await shot('09a-original')
  await area.fill('0.5')
  await area.press('Enter')
  await shot('09b-changed')
  const adopt=active.getByRole('button',{name:'采用',exact:true})
  await page.click('#playNow')
  await page.waitForSelector('#message.error')
  await adopt.click()
  const adjusted=await download('short')
  assert.equal(JSON.parse(new TextDecoder().decode(adjusted.modules.skill)).skills[0].area,.5)
  await press('F5')
  await playReady();await shot('10-replay')
  await cast('1');await shot('11-short')
  assert.equal(await game.getAttribute('data-hits'),'0')
  await press('Escape');await ready('skill')
  await area.fill('1.65');await area.press('Enter')
  await shot('12-restored')
  await adopt.click()
  await page.click('#playNow');await playReady();await wait(1350)
  await cast('1');await shot('13-contact')
  assert.equal(await game.getAttribute('data-hits'),'1')
  await press('r');await wait(1300)
  await press('Space');await wait(3100);await info()
  assert.ok(Number(await game.getAttribute('data-hits'))>=2)
  await shot('14-chain')
  await press('Escape');await ready('skill')
  await download('playable')
  if(end){const finish=end;end=null;await finish()}
  assert.deepEqual(errors,[])
  log('PASS player')
}catch(e){
  failed=e
  log(e.message.slice(0,650),e.stack?.split('\n').slice(-4))
  await shot('failed').catch(()=>{})
}finally{
  if(end)await end().catch(()=>{})
  await browser.close()
}
process.exit(failed?1:0)
