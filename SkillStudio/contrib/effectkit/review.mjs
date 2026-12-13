import {serve} from './server.mjs'
import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {phrases} from './samples.ts'
const short=process.argv.includes('--short')
const output=join(homedir(),'Documents','SkillStudioDev','contrib','effectkit',short?'short':'review')
await mkdir(output,{recursive:true})
const server=await serve()
const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling']})
try{
  const page=await browser.newPage({viewport:{width:1360,height:1040}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const $=s=>page.locator('#'+s)
  const click=async id=>$(id).click()
  const json=async()=>JSON.parse(await $('json').inputValue())
  const frame=async(n)=>page.evaluate(n=>{
    const e=document.querySelector('#tick')
    e.value=n;e.dispatchEvent(new Event('input'))
    const c=document.querySelector('canvas')
    return {img:c.toDataURL().split(',')[1],...JSON.parse(c.dataset.sample)}
  },n)
  const download=async(id,name)=>{
    const ready=page.waitForEvent('download')
    await click(id)
    const path=join(output,name)
    await (await ready).saveAs(path)
    return path
  }
  const report=[]
  const record=async name=>{
    const path=join(output,name)
    await mkdir(path,{recursive:true})
    const max=Number(await $('tick').getAttribute('max'))
    const samples=[]
    for(let n=0;n<=max;n++){
      const {img,...r}=await frame(n)
      samples.push({n,...r})
      await writeFile(join(path,String(n).padStart(3,'0')+'.png'),Buffer.from(img,'base64'))
    }
    const enc=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-framerate','30','-i',join(path,'%03d.png'),
      '-c:v','libx264','-threads','3','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',path+'.mp4'])
    assert.equal(enc.status,0,enc.stderr.toString())
    await writeFile(path+'.json',JSON.stringify(samples))
    const summary={name,frames:max+1,contact:samples.find(r=>r.hit!==null)?.n??null,
      peak:Math.max(...samples.map(r=>r.commands)),points:Math.max(...samples.map(r=>r.points)),
      dropped:samples.reduce((n,r)=>n+r.dropped,0)}
    console.log(summary)
    assert.equal(summary.dropped,0)
    assert.equal(samples.at(-1).commands,0)
    assert.equal(summary.contact===null,name.endsWith('miss'))
    report.push(summary)
  }
  for(const [i,style] of ['light','weight'].entries()){
    await page.goto('http://127.0.0.1:49334/')
    await page.waitForSelector('[data-ready="yes"]')
    await $('style').selectOption(style)
    await $('text').fill(phrases[i])
    await click('preview')
    await page.screenshot({path:join(output,style+'-edit.png')})
    const original=await json()
    assert.equal(original.layers.length,7+i)
    await click('accept')
    const saved=await download('save',style+'.fxscene.json')
    await download('fx',style+'.fx.json')
    await download('project',style+'.skillproject')
    const sample=i?39:31,hash=async()=>createHash('sha256').update((await frame(sample)).img).digest('hex')
    const expected=await hash()
    await click('new');await click('accept')
    await $('open').setInputFiles(saved)
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已打开'))
    await click('accept')
    assert.deepEqual(await json(),original)
    assert.equal(await hash(),expected)
    await $('show').uncheck()
    await record(style+'-off')
    await $('show').check()
    await record(style+'-front')
    if(short)continue
    await $('view').selectOption('back')
    await record(style+'-back')
    await $('view').selectOption('front')
    await click('swap')
    await record(style+'-swap')
    await click('cancel')
    await click('miss')
    await record(style+'-miss')
    await click('cancel')
    await frame(sample)
    await page.locator('#layers button[value=l3]').click()
    await $('text').fill('改成粉色，保留节奏')
    await click('preview')
    assert.equal((await json()).layers[2].material.color,'#ff88c2')
    await click('compare');assert.equal(await hash(),expected)
    await click('compare');assert.notEqual(await hash(),expected)
    await click('cancel');assert.deepEqual(await json(),original)
    await click('preview');await click('accept')
    await download('save',style+'-grade.fxscene.json')
    await $('solo').check()
    await record(style+'-solo')
    await $('solo').uncheck()
    await record(style+'-grade')
    await click('clear')
    await page.locator('#layers button[value=l1]').click()
    await $('anchor').selectOption('left')
    await click('paint');await click('accept')
    const relocated=await json()
    assert.equal(relocated.layers[0].anchor,'left')
    await download('save',style+'-left.fxscene.json')
    await record(style+'-left')
    assert.deepEqual(errors,[])
  }
  await page.close()
  const player=await browser.newPage({viewport:{width:520,height:320}})
  await player.route('http://127.0.0.1:49334/*.mp4',async route=>{
    const file=join(output,new URL(route.request().url()).pathname.slice(1))
    await route.fulfill({body:await readFile(file),contentType:'video/mp4'})
  })
  for(const item of report){
    const info=await player.evaluate(async url=>{
      const v=document.createElement('video')
      document.body.replaceChildren(v)
      v.muted=true;v.src=url;v.playbackRate=1;v.width=480;v.preload='auto'
      const ended=new Promise((r,j)=>{v.onended=r;v.onerror=()=>j('decode')})
      if(v.readyState<4)await Promise.race([ended,new Promise(ok=>v.oncanplaythrough=ok)])
      await v.play()
      const start=performance.now()
      await ended
      const {totalVideoFrames,droppedVideoFrames}=v.getVideoPlaybackQuality()
      return {duration:v.duration,elapsed:(performance.now()-start)/1000,totalVideoFrames,droppedVideoFrames}
    },'http://127.0.0.1:49334/'+item.name+'.mp4')
    item.playback=info
    assert.equal(info.totalVideoFrames,item.frames)
  }
  await writeFile(join(output,'review.json'),JSON.stringify(report,null,2))
  console.log('Reopened, compared, decoded',report.length,'clips, dropped',report.reduce((n,r)=>n+r.playback.droppedVideoFrames,0))
}finally{await browser.close();server.closeAllConnections();server.close()}
