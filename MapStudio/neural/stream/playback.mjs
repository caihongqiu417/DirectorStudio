// Verify the local review links and play each complete take at 1×.
import {chromium} from 'playwright-core'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {existsSync} from 'node:fs'
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir=resolve(process.argv[2])
const executablePath=process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p))
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu','--disable-accelerated-video-decode',
    '--disable-background-networking','--autoplay-policy=no-user-gesture-required']})
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort())
  await page.goto(pathToFileURL(join(dir,'review.html')).href)
  const buttons=page.locator('nav button'),rows=[]
  assert.equal(await buttons.count(),8)
  await page.waitForFunction(()=>document.querySelector('video').readyState===4)
  await page.waitForTimeout(1500)
  await page.screenshot({path:join(dir,'review.png'),fullPage:true})
  for(const btn of await buttons.all()){
    await btn.click()
    await page.waitForFunction(()=>document.querySelector('video').readyState===4)
    const row=await page.locator('video').evaluate(async v=>{
      const start=performance.now()
      v.playbackRate=1
      await v.play()
      await new Promise((ok,no)=>{
        const timer=setTimeout(()=>no(Error('回放超时')),60000)
        v.onended=()=>{clearTimeout(timer);ok()}
        v.onerror=()=>{clearTimeout(timer);no(Error(v.error.message))}
      })
      const q=v.getVideoPlaybackQuality()
      return {url:v.src,duration:v.duration,rate:v.playbackRate,wallMs:performance.now()-start,
              decoded:q.totalVideoFrames,dropped:q.droppedVideoFrames}
    })
    rows.push(row)
    console.log(row)
    await writeFile(join(dir,'playback.json'),JSON.stringify(rows,null,2))
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
