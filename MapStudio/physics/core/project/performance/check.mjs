import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {sha} from '../pack.mjs'

export async function verifyPerformance({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie}){
  const load=async name=>JSON.parse(await readFile(join(fixtures,name+'.json'),'utf8'))
  const download=async(name,button,expected)=>{
    const ready=page.waitForEvent('download')
    await click(button)
    const file=dest(name+({arm:'.combined.json',pack:'.directorpack',linked:'-linked.directorpack',save:'.take.json'})[button])
    await (await ready).saveAs(file)
    await wait('open')
    if(expected)assert.equal(await sha(await readFile(file)),expected)
    return file
  }
  const preview=async()=>{
    await click('preview');await wait('approve')
    for(const id of ['save','pack','arm','linked','open','library'])assert(await at(id).isDisabled())
  }
  const step=async button=>{await click(button);await wait('approve');await click('approve')}
  for(const {i,choice,copy,track,exchange,start,changed} of await load('report')){
    const source=await load(i+'.original.take')
    if(i)await at('library').selectOption(String(i))
    await wait('preview')
    await at('choice').selectOption(String(choice))
    await preview();await click('approve')
    await preview();await click('approve')
    const title='交接时稳住肘部，松手时放开手指'
    assert.equal(await at('choice').locator('option:checked').innerText(),title)
    assert(await at('arm').isHidden())
    await preview()
    assert.equal(await at('left').innerText(),'已确认 · 落地版')
    const summary=await at('summary').innerText()
    assert(summary.includes('手臂轨道')&&summary.includes('0 段需查'))
    await seek(exchange)
    const arm=await at('detail').innerText()
    assert.match(arm,/腕弯/)
    assert(!await pixels())
    await snap(i+'-arm')
    if(movie){
      await shoot(i+'-front',source,0)
      await shoot(i+'-back',source,1)
      await page.locator('[data-view="0"]').click()
    }
    await click('closeup')
    await seek(start)
    const fingers=await at('detail').innerText()
    assert.match(fingers,/指面移动/)
    assert(!await pixels())
    await snap(i+'-open')
    if(movie)await shoot(i+'-hand',source,0)
    for(let t=source.frames.length-1;t>=0;t--){
      await seek(t)
      if(!changed.includes(t))assert(await pixels(),'未调整的画面被改动 F'+t)
    }
    await click('discard')
    assert(await at('arm').isHidden())
    await preview();await click('approve')
    assert(await at('arm').isVisible())
    const pkg=await download(i,'pack',copy)
    await download(i,'arm',track)
    const linked=await download(i,'linked')
    const signature=await sha(await readFile(linked))
    const take=await download(i,'save')
    await step('undo')
    assert(await at('arm').isHidden())
    await download(i+'-undo','pack',copy)
    await step('redo')
    await download(i+'-redo','arm',track)
    await at('open').setInputFiles(pkg)
    await wait('preview')
    assert(await at('arm').isHidden())
    assert.equal(await at('choice').locator('option:checked').innerText(),title)
    await at('open').setInputFiles(linked)
    await wait('preview')
    assert(await at('linked').isVisible())
    await seek(exchange)
    assert.match(await at('detail').innerText(),/腕弯/)
    await seek(start)
    assert.match(await at('detail').innerText(),/指面移动/)
    await download(i+'-again','linked',signature)
    await download(i+'-linked','arm',track)
    await download(i+'-ordinary','pack',copy)
    await at('open').setInputFiles(take)
    await wait('preview')
    assert(await at('arm').isVisible())
    await download(i+'-again','arm',track)
    await download(i+'-again','pack',copy)
    const bad=JSON.parse(await readFile(take,'utf8'))
    const {actor,side}=bad.native.combined.clip
    bad.frames[start].actors.find(a=>a.id===actor).joints[side+'Index3'][1]+=.01
    await at('open').setInputFiles({name:'changed.take.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(bad))})
    await page.waitForSelector('#status.bad')
    assert.match(await at('status').innerText(),/手臂预览/)
    await download(i+'-retained','arm',track)
    console.log(i,summary,arm,fingers)
    stats.clips.push({i,copy,track,summary,arm,fingers,changed,undo:true,redo:true,soloPackage:true,
      reopened:true,linked:signature,alteredFingerRejected:true})
  }
}
