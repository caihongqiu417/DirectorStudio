// Offline / software-only integration test. Keep screenshots outside the source tree.
import {chromium} from 'playwright-core'
import {existsSync} from 'node:fs'
import {mkdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const [input,out]=process.argv.slice(2)
await mkdir(out,{recursive:true})
const executablePath=process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p))
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu','--disable-accelerated-video-decode','--disable-background-networking','--disable-webgl','--no-first-run']})
try{
  const page=await browser.newPage({viewport:{width:1380,height:940},deviceScaleFactor:1})
  page.setDefaultTimeout(120000)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
  await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort())
  await page.goto(pathToFileURL(join(resolve(input),'review.html')).href)
  await page.waitForFunction(()=>document.querySelector('#clock').textContent.length>0)
  const click=id=>page.locator('#'+id).click()
  const seek=async i=>{
    const rect=await page.locator('#timeline').boundingBox()
    await page.mouse.click(rect.x+rect.width*i/523,rect.y+5)
    assert.equal(await page.locator('#timeline').getAttribute('aria-valuenow'),String(i))
  }
  const snap=name=>page.screenshot({path:join(out,name+'.png')})
  const same=()=>page.evaluate(()=>document.querySelector('#left').toDataURL()===document.querySelector('#right').toDataURL())
  await seek(110)
  await snap('contact')
  assert(!await same())
  await click('undo');assert(await same())
  await click('undo');assert(!await same())
  await click('back');await snap('back')
  await click('cloth');await snap('back-open')
  await click('above');await snap('above')
  await click('cloth');await click('field');await click('side')
  await seek(390);await snap('side')
  await click('field')
  await click('front');await seek(54)
  await snap('hand')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await page.locator('#timeline').getAttribute('aria-valuenow'),'53')
  await page.keyboard.press('ArrowRight')
  await click('speed')
  assert.equal(await page.locator('#speed').getAttribute('aria-pressed'),'true')
  await click('play')
  await page.waitForFunction(()=>Number(document.querySelector('#timeline').getAttribute('aria-valuenow'))>56)
  await click('play')
  await click('speed')
  await seek(0)
  const stats=await page.evaluate(async()=>{
    const ticks=[],clock=document.querySelector('#timeline'),btn=document.querySelector('#play')
    const watcher=new MutationObserver(()=>ticks.push(+clock.getAttribute('aria-valuenow')))
    watcher.observe(clock,{attributeFilter:['aria-valuenow']})
    const before=performance.now()
    btn.click()
    while(btn.textContent==='暂停')await new Promise(requestAnimationFrame)
    watcher.disconnect()
    return {ticks:[...new Set(ticks)],ms:performance.now()-before}
  })
  assert.deepEqual(errors,[])
  assert.equal(stats.ticks.at(-1),523)
  await writeFile(join(out,'browser.json'),JSON.stringify({errors,...stats},null,2))
  assert.deepEqual(stats.ticks,Array.from({length:524},(_,i)=>i))
  console.log('审片页通过',stats.ticks.length,stats.ms)
}finally{await browser.close()}
