import {offline,watch} from '../desk/play.mjs'
import {resolve,join,dirname} from 'node:path'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {sha,readPack} from '../pack.mjs'
import {sample} from './sample.mjs'
import {prepareHold,readTrack} from './index.mjs'

const dir=resolve(process.argv[2]),base=dirname(dirname(dir)),out=await mkdtemp(join(dirname(dir),'review-'))
const evidence=await mkdtemp(join(out,'browser-'))
console.log(out)
const html=await readFile(join(dir,'index.html'),'utf8')
const payload=html.match(/<script id="jobs" type="application\/json">(.+?)<\/script>/s)[1]
const jobs=JSON.parse(payload)
await offline(evidence,async(page,info)=>{
  const report=[],click=q=>page.locator(q).click()
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#download').disabled&&
    document.querySelector('#media').textContent==='正反机位已核对'&&
    !document.querySelector('video').seeking&&document.querySelector('video').readyState>=2)
  const state=async s=>{await ready();assert.equal(await page.textContent('#state'),s)}
  let downloads=0
  page.on('download',()=>downloads++)
  await page.goto(pathToFileURL(join(dir,'index.html')).href)
  info.clips=[]
  async function checkClip(i,side,review){
    const file=i+'-'+side+'.mp4'
    const clip=await sha(await readFile(join(dir,file)))
    assert.equal(await sha(Buffer.from(jobs[i].films[side],'base64')),clip)
    assert(await page.evaluate(()=>document.querySelector('video').currentSrc.startsWith('blob:')))
    info.clips.push({file,clip,source:review.source,token:review.token,candidate:jobs[i].receipt.candidate})
  }
  const save=async(q,file)=>{
    const event=page.waitForEvent('download')
    await click(q)
    await (await event).saveAs(join(out,file))
    return readFile(join(out,file))
  }
  for(let i=0;i<2;i++){
    const {bytes,receipt,data}=await sample(base,i)
    const session=await prepareHold(bytes,receipt,data)
    const review=session.preview()
    await page.locator('#works button').nth(i).click()
    await state('原版')
    assert(await page.isDisabled('#approve'))
    assert.equal(await page.textContent('#title'),review.title)
    await click('#preview')
    await state('预览中，尚未另存')
    const tick=await page.inputValue('input[type=range]')
    await click('#back');await ready()
    await checkClip(i,'back',review)
    assert.equal(await page.inputValue('input[type=range]'),tick)
    await click('#prev');await click('#next');await ready()
    assert.equal(await page.inputValue('input[type=range]'),tick)
    await page.selectOption('select','.5')
    await click('#loop')
    assert(await page.evaluate(()=>{const v=document.querySelector('video');return v.loop&&v.playbackRate===.5}))
    await click('#loop');await page.selectOption('select','1')
    await page.screenshot({path:join(out,i+'-back.png'),fullPage:true})
    await click('#front');await ready()
    await checkClip(i,'front',review)
    await page.screenshot({path:join(out,i+'-front.png'),fullPage:true})
    const count=downloads
    await click('#approve');await click('#cancel')
    assert.equal(downloads,count)
    assert(await page.isDisabled('#undo'))
    await click('#approve')
    const copy=await save('#save',i+'.directorpack')
    await state('持有修正副本')
    const actual=await readPack(copy)
    const tape=await readTrack(actual.doc,actual.doc.handoffs[0])
    assert.equal(tape.source,review.source)
    assert.deepEqual(tape.keys.map(k=>k.tick),review.frames)
    report.push({...review,signature:actual.signature})
    await click('#undo')
    await state('已撤销，恢复原版')
    assert.deepEqual(await save('#download',i+'-undo.directorpack'),bytes)
    await click('#redo')
    await state('持有修正副本')
    assert.deepEqual(await save('#download',i+'-redo.directorpack'),copy)
    await page.setInputFiles('#pick',join(out,i+'-undo.directorpack'))
    await state('原版')
    await page.setInputFiles('#pick',join(out,i+'.directorpack'))
    await state('持有修正副本')
    await page.setInputFiles('#pick',{name:'bad.directorpack',mimeType:'application/octet-stream',buffer:copy.subarray(1)})
    await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('没有匹配的采样'))
    await state('持有修正副本')
    await click('#undo')
    await state('已撤销，恢复原版')
    assert.equal(await sha(bytes),receipt.copy)
  }
  info.downloads=downloads
  assert.equal(downloads,6)
  await writeFile(join(out,'report.json'),JSON.stringify(report),{flag:'wx'})
  // A late decoder failure must close an already open confirmation as well.
  info.blocked=[]
  async function blocked(reason){
    await page.waitForFunction(()=>document.querySelector('#media').textContent.includes('无法确认'))
    assert(!await page.locator('dialog').isVisible())
    for(const id of ['preview','approve','save']){
      assert(await page.isDisabled('#'+id))
      await page.dispatchEvent('#'+id,'click')
    }
    assert(!await page.locator('dialog').isVisible())
    assert(await page.isDisabled('#undo'))
    assert.equal(downloads,6)
    info.blocked.push(reason)
  }
  await click('#preview');await ready()
  await click('#approve')
  assert(await page.locator('dialog').isVisible())
  await page.dispatchEvent('video','error')
  await blocked('确认窗口打开后发生播放错误')
  // Mutate payloads only in memory. No damaged HTML, packs or movies on disk.
  const damaged=async(changed)=>{
    await page.setContent(html.replace(payload,()=>JSON.stringify(changed).replaceAll('<','\\u003c')))
    await page.waitForFunction(()=>!document.querySelector('#open').disabled)
  }
  const bad=structuredClone(jobs)
  bad[0].films.front=jobs[1].films.front
  bad[1].films.back=jobs[1].films.back.slice(0,-4)
  await damaged(bad)
  await blocked('正面错用同帧率同长度的另一件作品')
  await page.locator('#works button').nth(1).click()
  await page.waitForFunction(()=>!document.querySelector('#open').disabled)
  assert.equal(await page.textContent('#title'),report[1].title)
  await blocked('未切换到的背面片段被截断')
  await damaged([jobs[1],jobs[0]])
  await blocked('作品、候选和双机位一起调换')
  await page.screenshot({path:join(out,'blocked.png'),fullPage:true})
  await watch(page,info,dir,evidence)
  assert.equal(info.movies.length,4)
  info.movies.forEach(m=>{
    const job=report[Number(m.file.split('-')[0])]
    assert.equal(m.count,job.duration);assert.equal(m.fps,job.fps)
  })
})
