import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const [input,out]=process.argv.slice(2)
await mkdir(out,{recursive:true})
const executablePath=process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p))
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu','--disable-background-networking','--disable-webgl','--no-first-run']})
const errors=[],trials=[]
try{
  const page=await browser.newPage({viewport:{width:1440,height:940},deviceScaleFactor:1})
  page.setDefaultTimeout(240000)
  page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,280))})
  await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort())
  await page.goto(pathToFileURL(resolve(input)).href)
  const wait=async id=>{
    await page.waitForFunction(id=>document.querySelector('#status.bad')||!document.getElementById(id).matches(':disabled'),id)
    if(await page.locator('#status.bad').count())throw Error(await page.locator('#status').innerText())
  }
  await wait('preview')
  const click=id=>page.locator('#'+id).click()
  const seek=i=>page.locator('#scrub').evaluate((slider,t)=>{slider.value=t;slider.dispatchEvent(new Event('input'))},i)
  const same=()=>page.evaluate(()=>document.querySelector('#a').toDataURL()===document.querySelector('#b').toDataURL())
  const stats=async id=>{
    const entry={id,summary:await page.locator('#summary').innerText(),status:await page.locator('#status').innerText(),equal:await same()}
    console.log(entry)
    trials.push(entry)
    await page.screenshot({path:join(out,id+'.png')})
    return entry
  }
  const stage=async(key='preview')=>{await click(key);await wait('approve');assert(await page.locator('#save').isDisabled())}
  const edit=async(index,axis,value)=>{
    await page.locator('#choice').selectOption(String(index))
    await page.locator('#v'+axis).fill(String(value))
    await stage()
  }
  await seek(110)
  assert((await stats('original')).equal)
  await page.locator('[data-lane="2"]').click()
  assert.equal(await page.locator('#scrub').inputValue(),'11')
  await seek(110)
  await edit(0,0,48)
  assert(!(await stats('raise')).equal)
  await click('approve')
  const download=page.waitForEvent('download')
  await click('save')
  const path=join(out,'confirmed.take.json')
  await (await download).saveAs(path)
  assert.equal(JSON.parse(await readFile(path,'utf8')).metadata.seatHeightM,.48)
  const reverted=performance.now()
  await stage('undo')
  const undoMs=performance.now()-reverted
  const undo=await stats('undo')
  undo.previewMs=undoMs
  assert(undo.equal)
  assert.match(undo.status,/缓存/)
  await click('approve')
  const restored=performance.now()
  await stage('redo')
  const redoMs=performance.now()-restored
  const redo=await stats('redo')
  redo.previewMs=redoMs
  assert(!redo.equal)
  assert.match(redo.status,/缓存/)
  await click('discard')
  assert(await same())
  await seek(11)
  await edit(1,0,72)
  assert(!(await stats('move')).equal)
  await click('discard')
  await seek(12)
  await edit(2,1,.65)
  await seek(11);assert(await same())
  await seek(19);assert(!(await stats('push')).equal)
  await click('discard')
  await seek(390)
  await edit(3,2,-55)
  await page.locator('[data-view="3"]').click()
  const cloth=await stats('cloth')
  assert(!cloth.equal)
  assert.match(cloth.summary,/碰布 0 帧/)
  await click('discard')
  await page.locator('#choice').selectOption('2')
  await page.locator('#v0').fill('1')
  await click('preview')
  await click('discard')
  assert(await same())
  page.on('dialog',d=>d.accept())
  await page.locator('#open').setInputFiles(path)
  await page.waitForFunction(()=>document.querySelector('#revision').innerText==='V0'||document.querySelector('#status.bad'))
  await wait('preview')
  await seek(110)
  assert((await stats('reopen')).equal)
  await page.locator('#choice').selectOption('0')
  assert.equal(await page.locator('#v0').inputValue(),'48')
  assert.deepEqual(errors,[])
}finally{
  await writeFile(join(out,'log.json'),JSON.stringify({input,trials,errors},null,2))
  await browser.close()
}
