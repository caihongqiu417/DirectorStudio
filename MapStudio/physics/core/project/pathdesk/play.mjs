import {offline} from '../desk/play.mjs'
import {join} from 'node:path'
import {readFile,mkdtemp} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {prepare} from './data.mjs'
import {digest} from '../castdesk/session.mjs'

const [home,id]=process.argv.slice(2)
assert(/^editor-[\w-]+$/.test(id))
const dir=join(home,'pathdesk',id),out=await mkdtemp(join(dir,'check-'))
const html=join(dir,'index.html')
console.log(out)
const {jobs}=await prepare(home)
await offline(out,async(page,log)=>{
  log.editor=await digest(await readFile(html))
  log.records=[]
  log.movies=[]
  await page.goto(pathToFileURL(html).href)
  const click=id=>page.locator('#'+id).click({timeout:5000})
  for(const job of jobs){
    const {index:i,timing,seal}=job
    const save=async(action,kind)=>{
      const waiting=page.waitForEvent('download',{timeout:5000})
      await click(action)
      const download=await waiting
      const dest=join(out,i+'-'+log.records.length+'.directorpack')
      await download.saveAs(dest)
      const hash=await digest(await readFile(dest))
      assert.equal(hash,seal[kind])
      log.records.push({index:i,kind,hash})
    }
    const wait=async n=>page.waitForFunction(n=>{
      const v=document.querySelector('video')
      return v.readyState>=2&&!v.seeking&&+document.querySelector('#time').value===n
    },n,{timeout:5000})
    await click('work'+i)
    await wait(0)
    await click('cut')
    await wait(timing.cut)
    await click('peak')
    await wait(job.after.wrist.angle.tick)
    await click('approach')
    await wait(job.before.wrist.angle.tick)
    await click('elbow')
    await wait(job.after.retreat.tick)
    await page.screenshot({path:join(out,i+'-retreat.png'),fullPage:true})
    await click('cut')
    await wait(timing.cut)
    await click('prev')
    await wait(timing.cut-1)
    await click('next')
    await wait(timing.cut)
    await click('reverse')
    await wait(timing.cut)
    await click('speed')
    assert.equal(await page.locator('video').evaluate(el=>el.playbackRate),.5)
    await click('loop')
    assert(await page.locator('video').evaluate(el=>el.loop))
    await click('loop')
    await page.screenshot({path:join(out,i+'-reverse.png'),fullPage:true})
    for(const side of ['front','reverse']){
      await click('cut')
      await wait(timing.cut)
      await click(side)
      await wait(timing.cut)
      const observed=await page.evaluate(async()=>{
        const v=document.querySelector('video')
        v.currentTime=0
        await new Promise(resolve=>v.addEventListener('seeked',resolve,{once:true}))
        let callbacksAfterSeek=0
        function frame(){callbacksAfterSeek++;v.requestVideoFrameCallback(frame)}
        v.requestVideoFrameCallback(frame)
        await v.play()
        await new Promise(resolve=>v.addEventListener('ended',resolve,{once:true}))
        return {rate:v.playbackRate,ended:v.ended,seconds:v.duration,callbacksAfterSeek}
      })
      assert(observed.rate===1&&observed.ended&&Math.abs(observed.seconds*timing.fps-timing.frames)<.1)
      log.movies.push({index:i,side,...observed})
    }
    await click('preview')
    await click('cancel')
    assert(await page.locator('#save').isHidden())
    await click('preview')
    await save('confirm','candidate')
    await click('undo')
    await save('save','original')
    await click('redo')
    await save('save','candidate')
    console.log(i,log.movies.slice(-2),log.records.length)
  }
})
console.log(await digest(await readFile(join(out,'report.json'))))
