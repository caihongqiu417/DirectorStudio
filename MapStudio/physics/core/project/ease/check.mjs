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
  for(const {i,angle,linked,changed,track,retreat,focus,windows} of await read('report')){
    const copy=retreat??angle
    const take=await read(i+'.original.take')
    const select=async(text='缓缓放开手指')=>{
      const idx=await at('choice').locator('option').evaluateAll((rows,label)=>rows.findIndex(o=>o.text.includes(label)),text)
      assert(idx>=0)
      await at('choice').selectOption({index:idx})
    }
    await at('open').setInputFiles(join(fixtures,i+(retreat?'.angle':'')+'.directorpack'))
    await wait('preview')
    if(retreat){
      await select('收回接收者')
      await click('preview');await wait('approve')
      assert.equal(await at('left').innerText(),'已确认 · 持物角度')
      assert.match(await at('summary').innerText(),/另一只手腕最大偏移/)
      for(const key of ['save','pack','open','undo'])assert(await at(key).isDisabled())
      for(let t=take.frames.length-1;t>=0;t--){
        await seek(t)
        if(!await pixels())assert(windows.includes(t),'退手之外存在变化 F'+t)
      }
      await seek(focus)
      assert(!await pixels())
      await snap(i+'-retreat')
      if(movie){
        await shoot(i+'-retreat-front',take,0)
        await shoot(i+'-retreat-back',take,1)
        await page.locator('[data-view="0"]').click()
      }
      await click('discard')
      await download(i+'-angle','pack',angle)
      await select('收回接收者')
      await confirm('preview')
      const file=await download(i+'-retreat','pack',copy)
      await confirm('undo');await download(i+'-old','pack',angle)
      await confirm('redo');await download(i+'-restored','pack',copy)
      await at('open').setInputFiles(file);await wait('preview')
      assert.match(await at('summary').innerText(),/另一只手腕最大偏移/)
    }
    await select()
    await click('preview');await wait('approve')
    assert.equal(await at('left').innerText(),retreat?'已确认 · 退手':'已确认 · 持物角度')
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
    await download(i+'-discard','pack',copy)
    await select()
    await confirm('preview')
    const pkg=await download(i+'-linked','linked',linked)
    await download(String(i),'arm',track)
    await download(i+'-plain','pack',copy)
    const saved=await download(i,'save')
    await confirm('undo')
    assert(await at('linked').isHidden())
    await download(i+'-undo','pack',copy)
    await confirm('redo')
    await download(i+'-redo','linked',linked)
    for(const [k,file] of [pkg,saved].entries()){
      await at('open').setInputFiles(file);await wait('linked')
      await seek(changed[0])
      assert.match(await at('detail').innerText(),/指面移动/)
      await download(i+'-again-'+k,'linked',linked)
    }
    const broken=JSON.parse(await readFile(saved,'utf8'))
    if(retreat)broken.native.retreatEase=broken.native.ease
    else broken.native.ease=broken.native.combined
    await at('open').setInputFiles({name:'broken.take.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(broken))})
    await page.waitForSelector('#status.bad')
    await download(i+'-retained','linked',linked)
    stats.clips.push({i,angle,retreat,focus,linked,changed,different,discarded:true,undo:true,redo:true,reopened:true,retained:true})
  }
}
