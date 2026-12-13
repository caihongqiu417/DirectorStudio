import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join,resolve,dirname} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {offline} from './play.mjs'

if(!process.argv[2])throw Error('node check.mjs <desk 目录>')
const out=resolve(process.argv[2])
const test=await mkdtemp(join(out,'check-'))
const base=join(test,'异地复看 01'),dir=join(base,'review')
console.log(test)
const sha=b=>createHash('sha256').update(b).digest('hex')
const archive=await readFile(join(out,'review.zip'))
const files=unzipSync(archive)
for(const [key,b] of Object.entries(files)){
  assert(key.startsWith('review/')&&!key.includes('..')&&!key.includes('\\'))
  await mkdir(dirname(join(base,key)),{recursive:true})
  await writeFile(join(base,key),b)
}
const manifest=(await readFile(join(dir,'SHA256SUMS.txt'),'utf8')).trim().split('\n')
for(const line of manifest)assert.equal(sha(await readFile(join(dir,line.slice(66)))),line.slice(0,64))
assert.equal(manifest.length+1,Object.keys(files).length)
await offline(test,async (page,info)=>{
  info.archive=sha(archive)
  info.entries=manifest.length+1
  page.setDefaultTimeout(60000)
  const at=id=>page.locator('#'+id)
  const click=id=>at(id).click()
  const snap=name=>page.screenshot({fullPage:true,path:join(test,name+'.png')})
  await page.goto(pathToFileURL(join(dir,'index.html')).href)
  await page.waitForFunction(()=>document.querySelector('video').readyState>=2)
  assert.equal(await page.locator('[data-movie]').count(),10)
  for(const link of await page.locator('a').evaluateAll(nodes=>nodes.map(n=>n.href))){
    if(link.includes('#'))continue
    const target=fileURLToPath(link)
    assert(target.startsWith(dir))
    await readFile(target)
  }
  const seek=async name=>{
    await page.getByRole('button',{name,exact:true}).click()
    await page.waitForFunction(()=>!video.seeking&&video.readyState>=2)
  }
  await seek('罗盘 F36')
  await snap('index')
  await page.locator('[data-movie="films/back.mp4"]').click()
  await page.waitForFunction(()=>video.paused&&!video.seeking&&video.readyState>=2&&tick()===36)
  await click('prev')
  await page.waitForFunction(()=>tick()===35&&!video.seeking)
  await click('next')
  await page.waitForFunction(()=>tick()===36&&!video.seeking)
  await click('speed')
  assert.equal(await page.evaluate(()=>video.playbackRate),.5)
  await click('speed')
  await page.locator('[data-movie="films/front.mp4"]').click()
  await seek('杯 F20')
  assert.equal(await page.evaluate(()=>tick()),72)
  await snap('cup20')
  await page.locator('[data-movie="films/release-half.mp4"]').click()
  await seek('杯 F36')
  assert.equal(await page.evaluate(()=>tick()),36)
  for(const width of [1366,390]){
    await page.setViewportSize({width,height:860})
    await snap('width-'+width)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await page.setViewportSize({width:1460,height:930})
  info.playlist=[]
  await page.evaluate(()=>{
    window.finished=[]
    document.addEventListener('ended',e=>{
      const v=e.target,q=v.getVideoPlaybackQuality()
      window.finished.push({name:v.src.split('/').pop(),ended:v.ended,rate:v.playbackRate,total:q.totalVideoFrames,dropped:q.droppedVideoFrames})
    },true)
  })
  await click('all')
  await page.waitForFunction(()=>window.finished.length===10||!document.querySelector('#error').hidden)
  info.playlist=await page.evaluate(()=>window.finished)
  assert.equal(info.playlist.length,10)
  assert(info.playlist.every(m=>m.rate===1&&m.ended))
  await page.waitForFunction(()=>!video.seeking&&video.ended)
  await snap('shore')
  const download=page.waitForEvent('download')
  await page.locator('a[download]').first().click()
  const item=await download
  assert.equal(sha(await readFile(await item.path())),sha(files['review/projects/0-copy.directorpack']))
  info.download=true
  await click('studio')
  const ready=async id=>{
    await page.waitForFunction(id=>document.querySelector('#status.bad')||document.getElementById(id)?.matches(':enabled'),id)
    if(await page.locator('#status.bad').count())throw Error(await at('status').innerText())
  }
  await ready('preview')
  info.opened=[]
  for(const i of [0,1,2])for(const version of ['undo','copy']){
    const file=i+'-'+version+'.directorpack'
    await at('open').setInputFiles(join(dir,'projects',file))
    await ready('open')
    assert.equal(await at('revision').textContent(),'V0')
    const text=await at('summary').innerText()
    if(version==='copy')assert.match(text,/撞地冲量 1 帧/)
    info.opened.push({file,summary:text})
    if(version==='undo'&&i===0){
      await click('preview')
      await ready('approve')
      assert(await at('pack').isDisabled())
      assert.match(await at('summary').innerText(),/撞地冲量 1 帧/)
      await at('scrub').evaluate(e=>{e.value=36;e.dispatchEvent(new Event('input'))})
      await snap('preview')
      await click('discard')
      await ready('preview')
      assert.equal(await at('revision').textContent(),'V0')
      info.previewDiscard=true
    }
    console.log('opened',file)
  }
  await snap('desk')
})
