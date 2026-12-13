import {run,output,save} from './browser.mjs'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

async function record(page){
  // Preserve browser presentation times, including the software renderer's
  // stalls. A static preview stays on screen until the next presented frame.
  const cdp=await page.context().newCDPSession(page)
  const frames=[],writes=[]
  await mkdir(join(output,'presented'))
  cdp.on('Page.screencastFrame',({data,metadata,sessionId})=>{
    void cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
    const file='presented/'+String(frames.length).padStart(5,'0')+'.jpg'
    frames.push({file,seconds:metadata.timestamp})
    writes.push(writeFile(join(output,file),Buffer.from(data,'base64')))
  })
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:92,everyNthFrame:1})
  return async()=>{
    await cdp.send('Page.stopScreencast')
    await Promise.all(writes)
    assert(frames.length>1)
    const origin=frames[0].seconds
    for(const frame of frames)frame.seconds-=origin
    await save('presented.json',frames)
    const list=frames.map(({file,seconds},i)=>'file '+file+'\nduration '+
      Math.max(.001,(frames[i+1]?.seconds??seconds+1)-seconds).toFixed(6)).join('\n')
    await writeFile(join(output,'edit.ffconcat'),'ffconcat version 1.0\n'+list+'\nfile '+frames.at(-1).file+'\n')
    execFileSync('ffmpeg',['-n','-loglevel','error','-safe','1','-f','concat','-i','edit.ffconcat',
      '-vf','fps=24,format=yuv420p','-c:v','libx264','-threads','4','-crf','17','-movflags','+faststart','edit.mp4'],{cwd:output})
  }
}
await run('tests/lookdev/player.ts',1440,900,async page=>{
  const finish=await record(page)
  const ready=async()=>page.waitForFunction(()=>!document.querySelector('.look-lab').inert)
  const snapshots=[]
  const snap=async name=>{
    await ready()
    await page.screenshot({path:join(output,name+'.png')})
    const state=await page.evaluate(()=>{
      const {session:s,v}=window.lab
      const c=document.createElement('canvas')
      c.width=v.canvas.width;c.height=v.canvas.height
      const ctx=c.getContext('2d')
      ctx.drawImage(v.canvas,0,0)
      const pixels=ctx.getImageData(0,0,c.width,c.height).data
      let clip=0,white=0,mean=0
      for(let i=0;i<pixels.length;i+=4){
        const r=pixels[i],g=pixels[i+1],b=pixels[i+2]
        if(Math.max(r,g,b)>=254)clip++
        if(Math.min(r,g,b)>=251)white++
        mean+=.2126*r+.7152*g+.0722*b
      }
      const count=c.width*c.height
      return {sky:s.world.sky,world:s.world.id,ids:s.world.nodes.map(n=>n.id),revision:s.revision,
        preview:s.preview?.world.sky,view:v.view(),seconds:v.cache.clock.value,
        status:document.getElementById('status').textContent,channelClip:clip/count,white:white/count,mean:mean/count}
    })
    snapshots.push({name,...state})
    await save('steps.json',snapshots)
    console.log(name,state.revision,state.status,state.mean.toFixed(1))
    return state
  }
  const click=async id=>{
    await ready()
    await page.locator('#'+id).click()
    await ready()
  }
  const open=async path=>{
    await page.locator('#project').setInputFiles(path)
    await ready()
  }
  const download=async name=>{
    const done=page.waitForEvent('download')
    await click('save')
    const path=join(output,name+'.zaojing')
    await (await done).saveAs(path)
    return path
  }
  const cue=async words=>{
    await page.locator('#text').fill(words)
    await click('preview')
    assert(await page.locator('#save').isDisabled())
  }
  const dir=process.argv[2]
  await snap('00-blank')
  await page.getByRole('button',{name:'林间候客'}).click()
  const first=await snap('01-layout')
  assert(first.preview&&first.ids.length===0)
  await click('before')
  await snap('02-before')
  assert(await page.locator('#approve').isDisabled())
  await click('after')
  await click('approve')
  const committed=await snap('03-confirmed')
  assert(committed.ids.length>0)
  await page.locator('#camera').selectOption('2')
  await click('old')
  await snap('04-original')
  await click('new')
  const shade=await snap('05-shade')
  await cue('风大点，树下还能看清')
  const gust=await snap('06-gust')
  assert.deepEqual(gust.sky,shade.sky)
  assert(gust.preview.wind>shade.sky.wind&&gust.mean>shade.mean)
  await click('before')
  const original=await snap('07-check')
  assert.deepEqual(original.view,gust.view)
  assert.equal(original.seconds,gust.seconds)
  await click('after')
  await click('approve')
  const gustProject=await download('breeze')
  await click('undo')
  await snap('08-undo')
  await click('discard')
  await open(gustProject)
  const reopened=await snap('09-reopened')
  assert.deepEqual(reopened.sky,gust.preview)
  assert.deepEqual(reopened.ids,committed.ids)
  await page.locator('#image').setInputFiles(join(dir,'field-sunset-all.png'))
  await cue('')
  const image=await snap('10-reference')
  assert(image.preview&&image.preview.warmth!==reopened.sky.warmth)
  await click('discard')
  const reset=await snap('11-discard')
  assert.deepEqual(reset.sky,reopened.sky)
  await click('preview')
  await click('approve')
  const styled=await download('reference')
  await open(styled)
  const style=await snap('12-style')
  assert.deepEqual(style.sky,image.preview)
  await open(join(dir,'yard-sunset.zaojing'))
  await page.locator('#camera').selectOption('2')
  const a=await snap('13-sunset')
  await cue('亮一点但别把夕阳洗白')
  const b=await snap('14-bright')
  assert.equal(b.preview.hour,a.sky.hour)
  assert(b.mean>a.mean)
  assert(b.white<=a.white+.0001)
  await click('approve')
  await download('sunset')
  await open(join(dir,'existing-opened.zaojing'))
  const old=await snap('15-existing')
  await cue('薄雾，风大点')
  await click('approve')
  await open(await download('existing-edited'))
  const changed=await snap('16-existing-edited')
  assert.deepEqual(changed.ids,old.ids)
  assert.equal(changed.world,old.world)
  assert(changed.sky.wind>old.sky.wind)
  await finish()
})
