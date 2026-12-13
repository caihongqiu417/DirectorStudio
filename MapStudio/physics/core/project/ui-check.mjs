import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {readPack,sha} from './pack.mjs'

export async function verifyPackages({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie}){
  const library=resolve(import.meta.dirname,'../../../../Tools')
  const packs=['Verification/PropRecast/罗盘·双人交接','Verification/PropRecast/青釉杯·双人交接','Guide/练习作品/自选握点·青釉杯']
  const open=async path=>{
    await at('open').setInputFiles(path)
    await page.waitForFunction(()=>document.querySelector('#status.bad')||!document.querySelector('#open').disabled)
    await wait('preview')
    assert.equal(await at('revision').textContent(),'V0')
  }
  const download=async name=>{
    const ready=page.waitForEvent('download',{timeout:15000})
    await click('pack')
    const d=await ready
    const file=dest(name+'.directorpack')
    await d.saveAs(file)
    await wait('open')
    return file
  }
  for(const [i,pack] of packs.entries()){
    const path=join(library,pack+'.directorpack')
    const original=await readFile(path)
    const source=JSON.parse(await readFile(join(fixtures,i+'.original.take.json'),'utf8'))
    await open(path)
    const info={key:i,sha256:await sha(original)}
    assert.equal(source.native.signature,info.sha256)
    const later=i===2?29:49
    await seek(later)
    assert(await pixels())
    if(i===2){
      await at('v0').fill('0');await click('preview')
      assert(await page.locator('#status.bad').count())
      await at('v0').fill('15')
    }
    await click('preview');await wait('approve')
    assert(await at('pack').isDisabled())
    assert(!await pixels())
    info.summary=await at('summary').innerText()
    info.compute=await at('status').innerText()
    assert.match(info.summary,/撞地冲量 1 帧/)
    await snap(i+'-preview')
    if(movie){
      await shoot(i+'-front',source,0)
      await shoot(i+'-reverse',source,1)
      await page.locator('[data-view="0"]').click()
    }
    await seek(later)
    await click('approve')
    const exported=await download(i+'-copy')
    const edited=await readPack(await readFile(exported))
    info.copy=edited.signature
    const reference=await readPack(await readFile(join(fixtures,i+'.directorpack')))
    assert.deepEqual(edited.doc,reference.doc)
    info.sameDocument=true
    info.sameZip=reference.signature===edited.signature
    await click('undo');await wait('approve');assert(await pixels())
    await click('approve')
    const undone=await download(i+'-undo')
    assert.equal(await sha(await readFile(undone)),info.sha256)
    info.undo=true
    await click('redo');await wait('approve');assert(!await pixels())
    await click('discard');assert(await pixels())
    await open(exported)
    await seek(later);assert(await pixels())
    assert.match(await at('summary').innerText(),/撞地冲量 1 帧/)
    info.reopened=true
    if(i<2)await at('choice').selectOption('1')
    else await at('v0').fill('20')
    await click('preview');await wait('approve')
    if(i<2)assert.match(await at('summary').innerText(),/撞地冲量 0 帧/)
    else assert.match(await at('summary').innerText(),/撞地冲量 1 帧/)
    await click('discard')
    const corrupt=Buffer.from(original)
    corrupt[0]^=255
    await at('open').setInputFiles({name:'invalid.directorpack',mimeType:'application/octet-stream',buffer:corrupt.subarray(0,180)})
    await page.waitForFunction(()=>document.querySelector('#status.bad'))
    assert(await pixels())
    assert.equal(await sha(await readFile(path)),info.sha256)
    stats.clips.push(info)
    console.log(info)
    await writeFile(dest('result.json'),JSON.stringify(stats,null,2))
  }
  await at('library').selectOption('3')
  await wait('preview')
  await at('choice').selectOption({label:'走位 · 演员'})
  await at('v2').fill('75')
  await seek(30)
  await click('preview');await wait('approve')
  const summary=await at('summary').innerText()
  assert.match(summary,/碰物 28 帧/)
  assert.match(summary,/碰布 0 帧/)
  assert.match(summary,/演员涉水 124 帧/)
  assert(!await pixels())
  await snap('slope')
  await click('approve')
  await click('undo');await wait('approve')
  assert(await pixels())
  await click('approve')
  await at('v2').fill('400')
  await click('preview')
  assert(await page.locator('#status.bad').count())
  assert(await pixels())
  stats.slope={summary,undo:true,rejectedBoundary:true}
  console.log(summary)
}
