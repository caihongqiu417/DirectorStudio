import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {sha} from '../pack.mjs'

export async function verifyEase({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie}){
  const read=async name=>JSON.parse(await readFile(join(fixtures,name+'.json'),'utf8'))
  const download=async(name,button,hash)=>{
    const event=page.waitForEvent('download')
    await click(button)
    const file=dest(name+({arm:'.combined.json',save:'.take.json'}[button]??'.directorpack'))
    await (await event).saveAs(file)
    await wait('open')
    if(hash)assert.equal(await sha(await readFile(file)),hash)
    return file
  }
  const confirm=async action=>{await click(action);await wait('approve');await click('approve');await wait('open')}
  for(const {i,angle,linked,changed,track} of await read('report')){
    const take=await read(i+'.original.take')
    await at('open').setInputFiles(join(fixtures,i+'.directorpack'))
    await wait('preview')
    const select=async()=>{
      const idx=await at('choice').locator('option').evaluateAll(rows=>rows.findIndex(o=>o.text.includes('缓缓放开手指')))
      assert(idx>=0)
      await at('choice').selectOption({index:idx})
    }
    await select()
    await click('preview');await wait('approve')
    assert.equal(await at('left').innerText(),'已确认 · 持物角度')
    for(const id of ['save','pack','linked','arm','open','library','undo'])assert(await at(id).isDisabled())
    await seek(changed[0]);assert.match(await at('detail').innerText(),/指面移动/)
    await click('closeup')
    await snap(i+'-release')
    let different=0
    for(let t=take.frames.length-1;t>=0;t--){
      await seek(t)
      if(!await pixels()){assert(changed.includes(t),'预览意外改变 F'+t);different++}
    }
    assert(different>0)
    await click('closeup')
    if(movie){
      await shoot(i+'-front',take,0)
      await shoot(i+'-back',take,1)
      await page.locator('[data-view="0"]').click()
    }
    await click('discard')
    await download(i+'-discard','pack',angle)
    await select()
    await confirm('preview')
    const pkg=await download(i+'-linked','linked',linked)
    await download(String(i),'arm',track)
    await download(i+'-plain','pack',angle)
    const saved=await download(i,'save')
    await confirm('undo')
    assert(await at('linked').isHidden())
    await download(i+'-undo','pack',angle)
    await confirm('redo')
    await download(i+'-redo','linked',linked)
    for(const [k,file] of [pkg,saved].entries()){
      await at('open').setInputFiles(file);await wait('linked')
      await seek(changed[0])
      assert.match(await at('detail').innerText(),/指面移动/)
      await download(i+'-again-'+k,'linked',linked)
    }
    const broken=JSON.parse(await readFile(saved,'utf8'))
    broken.native.ease=broken.native.combined
    await at('open').setInputFiles({name:'broken.take.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(broken))})
    await page.waitForSelector('#status.bad')
    await download(i+'-retained','linked',linked)
    stats.clips.push({i,angle,linked,changed,different,discarded:true,undo:true,redo:true,reopened:true,retained:true})
  }
}
