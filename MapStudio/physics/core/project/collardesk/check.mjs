import {offline} from '../desk/play.mjs'
import {prepare} from './data.mjs'
import {readFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {sha} from '../pack.mjs'
import assert from 'node:assert/strict'
const [home,id,digest]=process.argv.slice(2)
assert(/^editor-[a-zA-Z0-9_-]+$/.test(id))
const folder=join(home,'collardesk',id)
const url=join(folder,'index.html')
assert.equal(await sha(await readFile(url)),digest)
const jobs=await prepare(home)
const out=await mkdtemp(join(folder,'check-'))
console.log(out)
const bytes=(j,key)=>Buffer.from(j.packs[key],'base64')
await offline(out,async(page,info)=>{
  page.setDefaultTimeout(9000)
  Object.assign(info,{editor:digest,records:[],movies:[],rejected:0,cancelled:0})
  let downloads=0
  page.on('download',()=>downloads++)
  const ready=()=>page.waitForFunction(()=>{
    const v=document.querySelector('video')
    return !document.querySelector('#work').inert&&v.readyState>=2&&!v.seeking
  })
  const seek=async t=>{
    await page.locator('#seek').evaluate((x,t)=>{x.value=t;x.dispatchEvent(new Event('input'))},t)
    await ready()
    await exact(t)
  }
  const exact=async t=>{
    assert.equal(+await page.locator('#seek').inputValue(),t)
    assert.equal(await page.evaluate(()=>+document.querySelector('#seek').min+
      Math.floor(document.querySelector('video').currentTime*24)),t)
  }
  const click=async(k,v)=>{await page.click('[data-'+k+'="'+v+'"]');await ready()}
  const snap=name=>page.screenshot({path:join(out,name+'.png'),fullPage:true})
  const open=async(buffer,ok)=>{
    const before=await page.locator('#current').textContent()
    await page.setInputFiles('#file',{name:'sample.directorpack',mimeType:'application/octet-stream',buffer})
    await page.waitForFunction(ok=>{
      const s=document.querySelector('#status')
      return ok?s.textContent.includes('重开成功'):s.classList.contains('warn')
    },ok)
    if(!ok){
      assert.equal(await page.locator('#current').textContent(),before)
      info.rejected++
    }
  }
  const save=async(j,key,action=key)=>{
    await page.click('[data-do="'+action+'"]')
    assert(await page.locator('dialog').isVisible())
    const pending=page.waitForEvent('download')
    await page.click('#save')
    const file=await pending
    const b=await readFile(await file.path())
    assert(b.equals(bytes(j,key)))
    const hash=await sha(b)
    assert.equal(hash,j.seal[key])
    info.records.push({work:j.i,mode:j.mode,action,key,hash})
  }
  await page.goto(pathToFileURL(url).href)
  await ready()
  for(const [n,j] of jobs.entries()){
    await click('i',j.i)
    await click('kind','parent')
    assert.equal(await page.locator('#works [aria-pressed=true]').textContent(),j.title)
    await open(bytes(j,'original'),true)
    const {frame:cut,fps,duration}=j.evidence.report.receipt
    const {first,last}=j.evidence.cover.trial.caps
    await seek(cut)
    for(const kind of ['source','parent','seam']){
      const close=kind==='seam',start=close?first:0,count=close?last-first+1:duration
      await click('kind',kind)
      await exact(cut)
      const focus=close?j.focus:cut
      await click('tick',focus)
      for(const side of ['front','reverse']){
        await click('side',side)
        await exact(focus)
        if(close){
          const index=(focus-first)*4+(side==='front'?0:2)+1
          const lastCell=page.locator('#values tr:last-child td:last-child')
          assert.equal(await lastCell.textContent(),j.rows[index].view.visibleMm.toFixed(2)+' mm')
        }
        if(kind!=='source')await snap(j.i+'-'+kind+'-'+side)
        await seek(start)
        await page.click('#play')
        await page.waitForFunction(()=>document.querySelector('video').ended)
        const stats=await page.locator('video').evaluate(v=>{
          const q=v.getVideoPlaybackQuality()
          return {frames:q.totalVideoFrames,rate:v.playbackRate,dropped:q.droppedVideoFrames,end:v.currentTime}
        })
        info.movies.push({work:j.i,mode:j.mode,kind,side,count,...stats})
        assert.equal(stats.rate,1)
        assert(Math.abs(stats.end*fps-count)<.1)
        assert.equal(+await page.locator('#seek').inputValue(),start+count-1)
        await seek(focus)
      }
      await seek(cut)
    }
    await page.click('#next')
    await ready()
    await exact(cut+1)
    await page.keyboard.press('ArrowLeft')
    await ready()
    await exact(cut)
    if(!n){
      await page.click('#loop')
      await page.click('#speed')
      await page.click('#play')
      await page.waitForFunction(()=>document.querySelector('video').currentTime>.64)
      await page.click('#play')
      assert(await page.locator('video').evaluate(v=>v.playbackRate===.5&&v.loop&&v.paused))
      await page.click('#loop')
      await page.click('#speed')
      await seek(j.focus)
      await click('kind','parent')
      await exact(j.focus)
      await snap('change')
    }
    for(const tick of [...j.evidence.alerts.map(a=>a.tick),j.focus+1,j.focus]){
      await click('kind','seam')
      await click('tick',tick)
      await exact(tick)
      if(j.evidence.alerts.some(a=>a.tick===tick))assert.match(await page.locator('#alert').textContent(),/多 2 对/)
      await click('side','front')
      await exact(tick)
      await click('kind','parent')
      await exact(tick)
      const expected=j.evidence.native.proof.data.change.shoulderMm[tick].toFixed(2)+' mm'
      assert.equal(await page.locator('#values tr:first-child td:last-child').textContent(),expected)
      if(tick===j.focus||tick===j.focus+1)await snap(n+'-F'+tick)
    }
    const was=downloads
    await page.click('[data-do=candidate]')
    await page.click('#cancel')
    await page.click('[data-do=candidate]')
    await page.keyboard.press('Escape')
    assert.equal(downloads,was)
    info.cancelled+=2
    await save(j,'parent')
    await save(j,'candidate')
    await save(j,'parent','undo')
    await save(j,'original','undo')
    await save(j,'parent','redo')
    await save(j,'candidate','redo')
    await open(bytes(jobs[n^1],'candidate'),false)
    await open(bytes(j,'original'),true)
    await open(bytes(jobs[n^1],'parent'),false)
    await open(bytes(j,'candidate'),true)
    const corrupt=bytes(j,'candidate')
    corrupt[2]^=1
    await open(corrupt,false)
    await save(j,'original','undo')
    console.log(j.title,j.mode,info.records.length,info.movies.length)
  }
  assert.equal(downloads,14)
  await page.setViewportSize({width:390,height:844})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await snap('narrow')
  console.log('dropped',info.movies.reduce((s,v)=>s+v.dropped,0))
})
