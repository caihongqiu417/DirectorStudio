import {chromium} from 'playwright-core'
import {existsSync,readFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {strict as assert} from 'node:assert'
const root=join(homedir(),'Documents/SkillStudioDev/contrib/music')
const browser=await chromium.launch({headless:true,args:['--disable-gpu'],
  executablePath:[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(x=>x&&existsSync(x))})
try{
  const page=await browser.newPage({viewport:{width:1280,height:848},acceptDownloads:true})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  const click=async id=>page.locator('#'+id).click()
  const rendered=()=>page.waitForSelector('#wav:enabled')
  const exportTo=async(id,name)=>{
    const wait=page.waitForEvent('download')
    await click(id)
    const download=await wait
    await download.saveAs(join(root,name))
    return readFileSync(join(root,name))
  }
  await page.goto(process.env.MUSIC_URL??pathToFileURL(join(root,'index.html')).href)
  await rendered()
  await page.screenshot({path:join(root,'player.png'),fullPage:true})
  await click('play')
  await page.waitForFunction(()=>Number(document.querySelector('#scrub').value)>.35)
  await click('play')
  const pos=await page.locator('#scrub').inputValue()
  await page.locator('#command').fill('第二段只留主旋律和拨弦')
  await page.locator('#command').press('Enter')
  await rendered()
  await click('ab');await rendered()
  assert.equal(await page.locator('#scrub').inputValue(),pos)
  await click('cancel')
  await page.locator('#parts button').nth(1).click()
  await page.locator('#command').fill('鼓减半')
  await page.locator('form button').click()
  await rendered()
  await click('accept')
  const bytes=await exportTo('save','ui.music.json')
  const file=JSON.parse(bytes.toString())
  assert.equal(file.recipe.sections[1].mix.drum,.5)
  assert.equal(file.recipe.sections[0].mix.drum,.78)
  const a=await exportTo('wav','ui.wav')
  assert.equal(a.length,24*48000*4+44)
  await click('thunder');await rendered()
  const choose=page.waitForEvent('filechooser')
  await click('open')
  await (await choose).setFiles(join(root,'ui.music.json'))
  await page.waitForSelector('#water.on')
  await rendered()
  assert.deepEqual(await exportTo('wav','reopened.wav'),a)
  await page.selectOption('#mode','miss');await rendered()
  await page.selectOption('#solo','answer');await rendered()
  assert.ok(!(await exportTo('wav','ui-solo.wav')).equals(a))
  await click('seam')
  await page.waitForFunction(()=>+document.querySelector('#scrub').value<2)
  await click('play')
  await page.setViewportSize({width:390,height:830})
  await page.screenshot({path:join(root,'phone.png'),fullPage:true})
  assert.equal(await page.evaluate(()=>document.body.scrollWidth),390)
  await page.selectOption('#mode','story');await page.selectOption('#solo','')
  await page.locator('#command').fill('只循环第二段')
  await page.locator('form button').click()
  await rendered()
  assert.equal((await exportTo('wav','ui-loop.wav')).length,16*48000*4+44)
  await click('seam')
  await page.waitForFunction(()=>{const t=Number(document.querySelector('#scrub').value);return t>8&&t<9})
  await click('play')
  assert.deepEqual(errors,[])
  console.log('Playback, A/B, cancellation, section gain, acceptance, JSON reopen, PCM equality, solo, full and sectional loop wrap, mobile width OK')
}finally{await browser.close()}
