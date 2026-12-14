import {offline} from '../desk/play.mjs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import assert from 'node:assert/strict'
const [home,dir,mode]=process.argv.slice(2)
assert(/^editor-[\w-]+$/.test(dir))
const area=join(home,'project/drapedesk')
const out=await mkdtemp(join(area,'check-'))
const main=join(area,dir,'index.html')
console.log(out)
await offline(out,async(page,info)=>{
  page.setDefaultTimeout(14000)
  page.on('pageerror',e=>console.log(e.message))
  const input=JSON.parse(await readFile(join(home,'project/drapehost/build-Pwp2aI/report.json')))
  const native=join(home,'project/drapehost/native-614bhbn3')
  const click=selector=>page.locator(selector).click()
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#change').disabled&&!document.querySelector('video').seeking)
  const play=()=>page.evaluate(async()=>{
    const v=document.querySelector('video')
    v.currentTime=0
    const end=new Promise((res,rej)=>{
      const alarm=setTimeout(()=>rej(Error('播放超时')),14000)
      v.onended=()=>{clearTimeout(alarm);res()}
    })
    const before=v.getVideoPlaybackQuality(),now=performance.now()
    await v.play()
    await end
    const after=v.getVideoPlaybackQuality()
    return {seconds:(performance.now()-now)/1000,rate:v.playbackRate,total:after.totalVideoFrames-before.totalVideoFrames,
      dropped:after.droppedVideoFrames-before.droppedVideoFrames,ended:v.ended,duration:v.duration}
  })
  await page.goto(pathToFileURL(main).href)
  const downloads=[]
  page.on('download',x=>downloads.push(x.suggestedFilename()))
  info.movies=[]
  for(let i=0;i<input.length/2;i++){
    if(i)await page.selectOption('#walk',String(i))
    await ready()
    assert(await page.locator('#take').isDisabled())
    await click('#change')
    await click('#cancel')
    assert(await page.locator('#pack').isDisabled())
    assert.equal(downloads.length,i*6)
    await click('#near')
    await ready()
    const t=await page.locator('#timeline').inputValue()
    const expected=JSON.parse(await readFile(join(native,'check.json')))[2*i+1].measured.closest.tick
    assert.equal(+t,expected)
    await click('#prev');await ready();await click('#next');await ready()
    assert.equal(+(await page.locator('#timeline').inputValue()),expected)
    await click('#slow');await click('#loop')
    assert(await page.evaluate(()=>{const v=document.querySelector('video');return v.loop&&v.playbackRate===.5}))
    await click('#slow');await click('#loop')
    for(const view of ['front','close','back']){
      await click('#near');await ready()
      await click('[data-view="'+view+'"]');await ready()
      assert.equal(+(await page.locator('#timeline').inputValue()),expected)
      if(view==='close')await page.screenshot({path:join(out,i+'.png'),fullPage:true})
      if(mode==='--quick')continue
      const observed=await play()
      assert(observed.ended&&observed.rate===1&&Math.abs(observed.duration*24-124)<.05)
      info.movies.push({i,view,...observed})
      console.log(i,view,observed.total,observed.dropped)
    }
    for(const j of [1,0,1]){
      const record=input[2*i+j]
      await click('#change')
      await click('#yes')
      await ready()
      for(const key of ['take','pack']){
        const [file]=await Promise.all([page.waitForEvent('download'),click('#'+key)])
        const bytes=await readFile(await file.path())
        const ref=key==='take'?join(home,record.file):join(native,record.label+'.directorpack')
        assert(bytes.equals(await readFile(ref)),'Unexpected download '+file.suggestedFilename())
        await page.setInputFiles('#open',ref)
        await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('逐字节一致'))
        await page.setInputFiles('#open',join(home,input[2*i+(1-j)].file))
        await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('不符'))
      }
    }
  }
  await page.selectOption('#walk','0');await ready()
  assert.match(await page.innerText('#active'),/校准版/)
  const altered=join(out,'mismatch.html')
  const html=await readFile(main,'utf8')
  const damaged=html.replace(/(id="payload"[^>]*>)(\w)/,(_,s,c)=>s+(c==='z'?'a':'z'))
  assert.notEqual(damaged===html,true)
  await writeFile(altered,damaged,{flag:'wx'})
  await page.goto(pathToFileURL(altered).href)
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已停止另存'))
  assert(await page.locator('#change').isDisabled())
  assert(await page.locator('#pack').isDisabled())
  info.downloads=downloads
  info.mismatchRejected=true
})
