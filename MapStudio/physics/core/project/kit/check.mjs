import {unzipSync} from 'fflate'
import {readFile,writeFile,mkdtemp,mkdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {dirname,resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {offline} from '../desk/play.mjs'

const root=resolve(process.argv[2])
const out=await mkdtemp(join(root,'test-'))
console.log(out)
const files=unzipSync(await readFile(join(root,'review.zip')))
const rows=new TextDecoder().decode(files['review/SHA256SUMS.txt']).trim().split('\n')
assert.equal(rows.length,Object.keys(files).length-1)
for(const line of rows){
  const [digest,name]=line.split('  ')
  assert(/^[a-z0-9/-]+(?:\.take)?\.[a-z0-9]+$/.test(name))
  const bytes=files['review/'+name]
  assert.equal(createHash('sha256').update(bytes).digest('hex'),digest)
  await mkdir(join(out,dirname(name)),{recursive:true})
  await writeFile(join(out,name),bytes,{flag:'wx'})
}
await offline(out,async (page,report)=>{
  await page.goto(pathToFileURL(join(out,'index.html')).href)
  const ready=()=>page.waitForFunction(()=>{const v=document.querySelector('video');return v.readyState>=2&&!v.seeking})
  const frame=()=>page.locator('output').innerText()
  const button=label=>page.getByRole('button',{name:label,exact:true})
  await ready()
  await page.locator('#marks button').nth(1).click()
  await ready()
  const count=await page.locator('nav button').count()
  const guard=count===46,scene=guard||count===45,ease=scene||count===35,variants=ease||count===32,steps=variants||count===27,knees=steps||count===25,linked=count===23||knees,revisions=count===20||linked,extended=count===15||revisions,measured=count===11||extended
  if(process.argv.includes('--guard'))assert(guard)
  if(process.argv.includes('--scene'))assert(scene)
  if(process.argv.includes('--ease'))assert(ease)
  if(process.argv.includes('--angles'))assert(variants)
  if(process.argv.includes('--steps'))assert(steps)
  const target=measured?26:29
  const at=t=>new RegExp('F '+t+' ')
  assert.match(await frame(),at(target))
  await page.screenshot({path:join(out,'preview.png'),fullPage:true})
  await button('反面').click()
  await ready()
  assert.match(await frame(),at(target))
  await button('前帧').click()
  await ready()
  assert.match(await frame(),at(target-1))
  await page.keyboard.press('ArrowRight')
  await ready()
  assert.match(await frame(),at(target))
  await button('半速').click()
  assert.equal(await page.locator('video').evaluate(v=>v.playbackRate),.5)
  await button('半速').click()
  report.clips=[]
  for(const group of await page.locator('nav button').all()){
    await group.click()
    const length=await page.locator('#angles button').count()
    for(let i=0;i<length;i++){
      await page.locator('#angles button').nth(i).click()
      await ready()
      const clip=await page.evaluate(async()=>{
        const v=document.querySelector('video')
        // Reload to discard any frames decoded by the prior seek or angle
        // switch. A quality counter also counts decoded seek targets.
        await new Promise((ok,no)=>{
          v.addEventListener('canplay',ok,{once:true})
          v.addEventListener('error',()=>no(Error('解码失败')),{once:true})
          v.load()
        })
        const start=performance.now()
        await v.play()
        await new Promise((ok,no)=>{
          v.addEventListener('ended',ok,{once:true})
          setTimeout(()=>no(Error('播放未结束')),15000)
        })
        const q=v.getVideoPlaybackQuality()
        return {movie:v.getAttribute('src'),elapsed:(performance.now()-start)/1000,duration:v.duration,rate:v.playbackRate,
          dropped:q.droppedVideoFrames,decoded:q.totalVideoFrames,count:Math.round(v.duration*24),ended:v.ended}
      })
      assert(clip.ended&&clip.elapsed>clip.duration-.15&&clip.rate===1)
      assert.equal(clip.decoded,clip.count)
      report.clips.push(clip)
    }
  }
  assert.equal(report.clips.length,guard?93:scene?91:ease?72:variants?66:steps?56:knees?52:linked?48:revisions?40:extended?31:measured?23:17)
  await page.setViewportSize({width:390,height:800})
  assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
  await page.setViewportSize({width:1436,height:945})
  report.files=await page.locator('footer a[href^="takes/"]').evaluateAll(links=>links.map(a=>a.getAttribute('href')))
  assert.equal(report.files.length,variants?23:steps?21:knees?19:linked?17:revisions?15:extended?12:9)
  if(variants){
    const angles=await page.locator('footer a[href^="angles/"]').evaluateAll(a=>a.map(i=>i.getAttribute('href')))
    assert.deepEqual(angles,['angles/0.directorpack','angles/1.directorpack'])
    report.files.push(...angles)
  }
  if(ease){
    const links=await page.locator('footer a[href^="ease/"]').evaluateAll(a=>a.map(i=>i.getAttribute('href')))
    assert.deepEqual(links,['ease/0.directorpack','ease/1.directorpack'])
    report.files.push(...links)
  }
  const bundles=await page.locator('footer a[href^="linked/"]').evaluateAll(a=>a.map(i=>i.getAttribute('href')))
  if(scene){
    for(const folder of ['retreat','release','road',...(guard?['guard']:[])]){
      const links=await page.locator('footer a[href^="'+folder+'/"]').evaluateAll(a=>a.map(i=>i.getAttribute('href')))
      assert.equal(links.length,folder==='road'?4:2)
      report.files.push(...links)
    }
  }
  if(bundles.length||steps||process.argv.includes('--bundled')){
    assert.deepEqual(bundles,['linked/0.directorpack','linked/1.directorpack'])
    report.files.push(...bundles)
  }
  if(revisions){
    const links=await page.locator('footer a[href^="player/"],footer a[href^="elbows/"]').evaluateAll(a=>a.map(i=>i.getAttribute('href')))
    assert.equal(links.length,linked?5:4)
    for(const link of links)assert(files['review/'+link])
    for(const i of [0,1]){
      const elbow=JSON.parse(new TextDecoder().decode(files['review/elbows/'+i+'.json']))
      assert.equal(elbow.copy,createHash('sha256').update(files['review/takes/'+i+'.directorpack']).digest('hex'))
      assert.notEqual(elbow.copy,createHash('sha256').update(files['review/player/'+i+'.directorpack']).digest('hex'))
    }
    report.separate=links
    if(linked){
      report.files.push(...links.filter(link=>link.startsWith('player/')))
      report.combined=await page.locator('footer a[href^="arm/"]').evaluateAll(a=>a.map(i=>i.getAttribute('href')))
      assert.equal(report.combined.length,2)
      for(const [i,link] of report.combined.entries()){
        const track=JSON.parse(new TextDecoder().decode(files['review/'+link]))
        assert.equal(track.copy,createHash('sha256').update(files['review/player/'+i+'.directorpack']).digest('hex'))
      }
    }
  }
  if(extended){
    report.tracks=[]
    for(const name of await page.locator('footer a[href^="tracks/"]').evaluateAll(links=>links.map(a=>a.getAttribute('href')))){
      const data=JSON.parse(new TextDecoder().decode(files['review/'+name]))
      const pkg=files['review/takes/'+name.split('/')[1].replace('.json','.directorpack')]
      assert.equal(createHash('sha256').update(pkg).digest('hex'),data.copy)
      report.tracks.push(name)
    }
    assert.equal(report.tracks.length,2)
  }
  for(const file of report.files)assert(files['review/'+file])
  await page.locator('#studio').click()
  await page.waitForSelector('#preview:enabled')
  assert.equal(await page.locator('#library option').count(),7)
  for(const file of report.files){
    await page.locator('#open').setInputFiles(join(out,file))
    await page.waitForFunction(()=>document.querySelector('#status.bad')||document.querySelector('#preview:enabled'))
    assert.equal(await page.locator('#status.bad').count(),0,await page.locator('#status').innerText())
    assert.equal(await page.locator('#revision').innerText(),'V0')
    if(measured&&file.includes('walk-'))assert.match(await page.locator('#summary').innerText(),/播放器整帧实测，相交 0 帧/)
    if(measured&&file==='takes/1.directorpack')assert.match(await page.locator('#summary').innerText(),/51 段，0 段需查/)
    if(file.startsWith('ease/')){
      assert(await page.locator('#linked').isVisible())
      assert.match(await page.locator('#summary').innerText(),/松手后缓缓放开手指/)
    }
    if(file.startsWith('retreat/')||file.startsWith('release/')){
      assert.equal(await page.locator('#linked').isVisible(),file.startsWith('release/'))
      assert.match(await page.locator('#summary').innerText(),/另一只手腕最大偏移/)
    }
    if(file.startsWith('guard/')){
      assert.match(await page.locator('#choice').innerText(),/试走两侧/)
      assert.match(await page.locator('#subtitle').innerText(),/源镜头/)
      assert.match(await page.locator('#summary').innerText(),file.includes('initial')?/腿脚入盒 16 帧/:/碰物 2 帧/)
    }else if(file.startsWith('road/')){
      assert.match(await page.locator('#choice').innerText(),/试摆箱|贴坡/)
      assert.match(await page.locator('#summary').innerText(),/演员涉水 (66|81) 帧/)
    }else if(file.includes('arm-')||file.startsWith('linked/')){
      if(file.startsWith('linked/'))assert(await page.locator('#linked').isVisible())
      assert(await page.locator('#arm').isVisible())
      assert.match(await page.locator('#summary').innerText(),/手臂轨道/)
    }else if(file.endsWith('.take.json')){
      assert.match(await page.locator('#summary').innerText(),/演员涉水 124 帧/)
      if(revisions)assert.equal((await page.locator('#choice').innerText()).includes('减少小腿穿插'),file.includes('route-'))
      if(knees)assert.equal((await page.locator('#choice').innerText()).includes('调整膝盖'),file.includes('leg-'))
      if(file.includes('knee-')){
        assert(await page.locator('#legView').isVisible())
        await page.locator('#legView').click()
        assert.match(await page.locator('#detail').innerText(),/小腿进入/)
      }
      if(file.includes('step-')||file.includes('stepfit-')){
        assert.equal(await page.locator('#legView').innerText(),'脚掌近景')
        await page.locator('#legView').click()
        assert.match(await page.locator('#detail').innerText(),/脚掌进入/)
      }
    }
    if(file.startsWith('player/')){
      assert(await page.locator('#arm').isHidden())
      assert.match(await page.locator('#summary').innerText(),/按外形落地/)
    }
    if(file.startsWith('angles/')){
      assert(await page.locator('#arm').isHidden())
      assert.match(await page.locator('#summary').innerText(),/持物角度试拍/)
    }
  }
  report.total=report.clips.reduce((n,c)=>n+c.count,0)
  report.dropped=report.clips.reduce((n,c)=>n+c.dropped,0)
  console.log(report.clips.length,report.files.length,report.total,report.dropped)
})
