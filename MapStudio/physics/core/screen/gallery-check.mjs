import {chromium} from 'playwright-core'
import {existsSync} from 'node:fs'
import {mkdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

if(!process.argv[2])throw Error('node gallery-check.mjs <实测目录>')
const dir=resolve(process.argv[2]),out=join(dir,'gallery')
await mkdir(out,{recursive:true})
const executablePath=process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p))
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu','--disable-accelerated-video-decode','--disable-background-networking','--disable-webgl','--no-first-run']})
try{
  const page=await browser.newPage({viewport:{width:1430,height:890},deviceScaleFactor:1,offline:true})
  const report={clips:[],errors:[],links:[],workbench:false,requests:[]}
  page.on('pageerror',e=>{report.errors.push(e.message);console.error(e)})
  page.on('request',r=>{if(/^https?:/.test(r.url()))report.requests.push(r.url())})
  await page.goto(pathToFileURL(join(dir,'index.html')).href)
  const snap=name=>page.screenshot({path:join(out,name+'.png'),fullPage:true})
  const click=id=>page.locator('#'+id).click()
  const ready=()=>page.waitForFunction(()=>document.querySelector('video').readyState>=2&&!document.querySelector('video').seeking)
  const seek=async n=>{
    await page.locator('input').evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('input'))},n)
    await ready()
    assert.equal(await page.locator('input').inputValue(),String(n))
  }
  const checkLinks=async()=>{
    for(const link of await page.locator('a').evaluateAll(links=>links.map(a=>a.href))){
      if(report.links.includes(link))continue
      const file=fileURLToPath(link)
      if(link.endsWith('studio/workbench.html')){report.workbench=existsSync(file);continue}
      assert(existsSync(file),file)
      report.links.push(link)
    }
  }
  await ready()
  const buttons=await page.locator('.clip').all()
  assert.equal(buttons.length,10)
  for(const [i,button] of buttons.entries()){
    await button.click()
    if(i===1||i===9)await click('play')
    await page.waitForFunction(()=>{const v=document.querySelector('video');return !v.paused&&v.currentTime>.22&&v.readyState>=2&&v.getVideoPlaybackQuality().totalVideoFrames>=3})
    await click('play')
    const clip=await page.locator('video').evaluate(v=>({src:v.currentSrc,time:v.currentTime,duration:v.duration,width:v.videoWidth,height:v.videoHeight,decoded:v.getVideoPlaybackQuality().totalVideoFrames}))
    assert(!report.clips.some(c=>c.src===clip.src))
    assert(await page.locator('#alert').isHidden())
    report.clips.push(clip)
    await checkLinks()
    if(!i){
      await page.locator('#cues button').nth(1).click();await ready()
      assert.equal(await page.locator('input').inputValue(),'329')
      await seek(330);await click('next');await ready()
      assert.equal(await page.locator('input').inputValue(),'331')
      await click('prev');await ready()
      assert.equal(await page.locator('input').inputValue(),'330')
      await click('speed');await click('loop')
      assert(await page.locator('video').evaluate(v=>v.playbackRate===.5&&v.loop))
      await click('speed');await click('loop')
      await snap('index')
    }
    if(i===8){
      await page.locator('#cues button').nth(2).click();await ready()
      assert.equal(await page.locator('input').inputValue(),'72')
      await snap('handoff')
    }
  }
  await buttons[0].click()
  await ready();await seek(115)
  for(const [width,height] of [[1366,768],[390,844]]){
    await page.setViewportSize({width,height})
    await snap('width-'+width)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await writeFile(join(out,'playback.json'),JSON.stringify(report,null,2))
  assert.deepEqual(report.errors,[])
  assert.deepEqual(report.requests,[])
  console.log(JSON.stringify({count:report.clips.length,links:report.links.length,workbench:report.workbench}))
}finally{await browser.close()}
