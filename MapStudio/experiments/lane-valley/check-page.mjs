import { chromium } from 'playwright-core'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const out=process.env.LANE_OUT
const browser=await chromium.launch({
  headless:true,executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--use-angle=swiftshader','--disable-background-networking','--disable-accelerated-video-decode']})
try{
  const page=await browser.newPage({viewport:{width:1440,height:940}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route(/^https?:/,r=>r.abort())
  await page.goto(pathToFileURL(join(out,'index.html')).href)
  await page.screenshot({path:join(out,'home.jpg'),quality:90})
  const distance=()=>page.locator('#distance').innerText()
  assert.match(await distance(),/86.15/)
  await page.locator('#toggle').click()
  assert.match(await distance(),/114.06/)
  await page.locator('#swap').click()
  assert.match(await distance(),/东 → 西/)
  await page.locator('#crossing').evaluate(img=>img.decode())
  await page.locator('#line').locator('polyline').first().waitFor()
  await page.locator('section').nth(1).screenshot({path:join(out,'check-route.jpg'),quality:94})
  await page.locator('#trace').click()
  assert.equal(await page.locator('#line polyline').count(),0)
  for(const button of await page.locator('[data-file]').all()){
    await button.click()
    assert.ok(await button.evaluate(async b=>{
      const img=document.getElementById(b.parentNode.dataset.image)
      await img.decode()
      return img.src.endsWith('/'+b.dataset.file+'.jpg')
    }))
  }
  await page.setViewportSize({width:390,height:844})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  await page.setViewportSize({width:1200,height:820})
  // Full MP4 playback at rate 1. Verify decoded dimensions, end event,
  // and frame counts without relying on a still or container metadata.
  const movie=await page.evaluate(async()=>{
    const v=document.querySelector('video')
    v.scrollIntoView();v.muted=true
    if(v.readyState<4)await new Promise((ok,no)=>{v.oncanplaythrough=ok;v.onerror=()=>no(v.error?.message)})
    const pending=new Promise((ok,no)=>{v.onended=ok;v.onerror=()=>no(v.error?.message)})
    await v.play()
    await pending
    const {totalVideoFrames,droppedVideoFrames}=v.getVideoPlaybackQuality()
    return {width:v.videoWidth,height:v.videoHeight,duration:v.duration,speed:v.playbackRate,totalVideoFrames,droppedVideoFrames}
  })
  assert.equal(movie.speed,1)
  assert.equal(movie.totalVideoFrames,109)
  assert.deepEqual(errors,[])
  writeFileSync(join(out,'playback.json'),JSON.stringify({movie,errors},null,2))
  console.log('page links, route, mobile, video',movie)
}finally{await browser.close()}
