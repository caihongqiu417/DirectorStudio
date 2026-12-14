import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {sha} from '../pack.mjs'

export async function verifyAngles({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie}){
  const read=async name=>JSON.parse(await readFile(join(fixtures,name+'.json'),'utf8'))
  const download=async(name,button,hash)=>{
    const event=page.waitForEvent('download')
    await click(button)
    const file=dest(name+(button==='pack'?'.directorpack':'.take.json'))
    await (await event).saveAs(file)
    await wait('open')
    if(hash)assert.equal(await sha(await readFile(file)),hash)
    return file
  }
  const confirm=async action=>{await click(action);await wait('approve');await click('approve')}
  const angleOption=async()=>{
    const idx=await at('choice').locator('option').evaluateAll(rows=>rows.findIndex(o=>o.text.startsWith('换持物角度')))
    assert(idx>=0)
    await at('choice').selectOption({index:idx})
  }
  for(const {i,choice,copy,angle,summary,start} of await read('report')){
    const source=await read(i+'.original.take')
    if(i)await at('library').selectOption(String(i))
    await wait('preview')
    await at('choice').selectOption(String(choice))
    await confirm('preview')
    await confirm('preview')
    await download(i+'-base','pack',copy)
    await angleOption()
    await click('preview');await wait('approve')
    assert.equal(await at('left').innerText(),'已确认 · 落地版')
    assert((await at('summary').innerText()).includes(summary.note))
    for(const id of ['save','pack','linked','arm','open','library','undo'])assert(await at(id).isDisabled())
    await seek(summary.exchange)
    assert(!await pixels())
    const detail=await at('detail').innerText()
    assert.match(detail,/递出腕弯/)
    assert.match(detail,/接收腕弯/)
    await snap(i+'-give')
    await seek(summary.receiver)
    await click('closeup');await page.locator('[data-view="1"]').click()
    await snap(i+'-receive')
    await click('closeup');await page.locator('[data-view="0"]').click()
    for(let t=source.frames.length-1;t>=start;t--){await seek(t);assert(await pixels(),'松手后变化 F'+t)}
    if(movie){
      await shoot(i+'-front',source,0)
      await shoot(i+'-back',source,1)
      await page.locator('[data-view="0"]').click()
    }
    await click('discard')
    await download(i+'-discard','pack',copy)
    await angleOption()
    await confirm('preview')
    assert(await at('linked').isHidden())
    const pkg=await download(i,'pack',angle)
    const take=await download(i,'save')
    await confirm('undo');await download(i+'-undo','pack',copy)
    await confirm('redo');await download(i+'-redo','pack',angle)
    for(const [k,file] of [pkg,take].entries()){
      await at('open').setInputFiles(file);await wait('preview')
      assert((await at('summary').innerText()).includes(summary.note))
      assert(!/稳住肘部|换持物角度/.test(await at('choice').innerText()))
      await download(i+'-again-'+k,'pack',angle)
    }
    const altered=JSON.parse(await readFile(take,'utf8'))
    altered.native.angle.held[0].position[0]+=.01
    await at('open').setInputFiles({name:'bad.take.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(altered))})
    await page.waitForSelector('#status.bad')
    await download(i+'-retained','pack',angle)
    stats.clips.push({i,copy,angle,summary,detail,discarded:true,undo:true,redo:true,reopened:true,retained:true})
  }
}
