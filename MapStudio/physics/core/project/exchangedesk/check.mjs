import {offline} from '../desk/play.mjs'
import {prepare} from './data.mjs'
import {readFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {sha} from '../pack.mjs'
import assert from 'node:assert/strict'
const [home,id,digest]=process.argv.slice(2)
assert(/^editor-[a-zA-Z0-9_-]+$/.test(id))
const folder=join(home,'exchangedesk',id)
const url=join(folder,'index.html')
assert.equal(await sha(await readFile(url)),digest)
const jobs=await prepare(home,'both')
const out=await mkdtemp(join(folder,'check-'))
console.log(out)
const bytes=(job,key)=>Buffer.from(job[key],'base64')
await offline(out,async(page,info)=>{
  page.setDefaultTimeout(9000)
  info.editor=digest
  info.records=[]
  info.movies=[]
  const downloads=[]
  page.on('download',d=>downloads.push(d.suggestedFilename()))
  const ready=()=>page.waitForFunction(()=>{
    const v=document.querySelector('video')
    return !document.querySelector('#work').inert&&v.readyState>=2&&!v.seeking
  })
  const seek=async t=>{
    await page.locator('#seek').evaluate((x,t)=>{x.value=t;x.dispatchEvent(new Event('input'))},t)
    await ready()
    assert.equal(await page.locator('video').evaluate(v=>Math.floor(v.currentTime*24)),t)
  }
  const snap=name=>page.screenshot({path:join(out,name+'.png'),fullPage:true})
  const open=async(j,key,ok=true)=>{
    await page.setInputFiles('#source',{name:'local.directorpack',mimeType:'application/octet-stream',buffer:bytes(j,key)})
    await page.waitForFunction(ok=>{
      const s=document.querySelector('#status')
      return ok?s.textContent.includes('重开成功'):s.classList.contains('warn')
    },ok)
    await ready()
  }
  const save=async(j,key)=>{
    await page.click('#apply')
    assert(await page.locator('dialog').isVisible())
    const pending=page.waitForEvent('download')
    await page.click('#save')
    const file=await pending
    const b=await readFile(await file.path())
    assert(b.equals(bytes(j,key)))
    const hash=await sha(b)
    assert.equal(hash,j.seal[key])
    info.records.push({file:file.suggestedFilename(),hash,selection:j.selection})
  }
  await page.goto(pathToFileURL(url).href)
  await ready()
  for(const [i,j] of jobs.entries()){
    await page.locator('#works button').nth(i%2).click()
    await ready()
    await page.locator('#variants button').nth(Math.floor(i/2)).click()
    await ready()
    assert.equal(await page.locator('#works [aria-pressed=true]').textContent(),j.label)
    await open(j,'original')
    const cut=j.baseline.receipt.frame
    await page.click('[data-tick="'+cut+'"]')
    await ready()
    assert.match(await page.locator('#note').textContent(),/指部皮肤/)
    for(const side of ['front','reverse']){
      await page.click('#'+side)
      await ready()
      assert.equal(+await page.locator('#seek').inputValue(),cut)
      if(i<2)await snap(i+'-'+side)
      await seek(0)
      await page.click('#play')
      await page.waitForFunction(()=>document.querySelector('video').ended)
      const stats=await page.locator('video').evaluate(v=>{
        const q=v.getVideoPlaybackQuality()
        return {frames:q.totalVideoFrames,rate:v.playbackRate,dropped:q.droppedVideoFrames,end:v.currentTime}
      })
      info.movies.push({i,side,...stats})
      assert.equal(stats.rate,1)
      assert(Math.abs(stats.end*j.baseline.receipt.fps-j.baseline.receipt.duration)<.1)
      await seek(cut)
    }
    await page.click('#next')
    await ready()
    assert.equal(+await page.locator('#seek').inputValue(),cut+1)
    await page.keyboard.press('ArrowLeft')
    await ready()
    assert.equal(+await page.locator('#seek').inputValue(),cut)
    if(!i){
      await page.click('#speed')
      await page.click('#loop')
      await page.click('#play')
      await page.waitForFunction(()=>document.querySelector('video').currentTime>1.12)
      await page.click('#play')
      assert(await page.locator('video').evaluate(v=>v.playbackRate===.5&&v.loop&&v.paused))
      await page.click('#speed')
      await page.click('#loop')
      await seek(30)
      await snap('withdraw')
      await page.locator('#variants button').nth(1).click()
      await ready()
      assert.equal(+await page.locator('#seek').inputValue(),30)
      await page.locator('#variants button').nth(0).click()
      await ready()
      await snap('priorToSave')
    }
    const prior=downloads.length
    await page.click('#apply')
    await page.click('#cancel')
    await page.click('#apply')
    await page.keyboard.press('Escape')
    assert.equal(downloads.length,prior)
    await save(j,'candidate')
    await save(j,'original')
    await save(j,'candidate')
    await open(jobs[1-i%2],'candidate',false)
    assert.match(await page.locator('#current').textContent(),/试拍/)
    await open(j,'original')
    assert.match(await page.locator('#current').textContent(),/原作/)
    await open(j,'candidate')
    assert.match(await page.locator('#current').textContent(),/试拍/)
    await open(jobs[(i+2)%jobs.length],'candidate')
    assert.equal(await page.locator('#variants button').nth(i<2?1:0).getAttribute('aria-pressed'),'true')
    console.log(i,j.label,j.selection,downloads.length)
  }
  assert.equal(downloads.length,12)
  await page.setViewportSize({width:390,height:844})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await snap('narrow')
  info.downloads=downloads
})
