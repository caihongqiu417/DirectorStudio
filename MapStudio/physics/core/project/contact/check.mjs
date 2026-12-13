import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {sha} from '../pack.mjs'

export async function verifyContact({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie}){
  const download=async (name,hash)=>{
    const ready=page.waitForEvent('download',{timeout:30000})
    await click('pack')
    const d=await ready
    const file=dest(name+'.directorpack')
    await d.saveAs(file)
    await wait('open')
    assert.equal(await sha(await readFile(file)),hash)
    return file
  }
  const report=JSON.parse(await readFile(join(fixtures,'report.json'),'utf8'))
  for(const [i,key] of [...new Set(report.map(x=>x.i))].entries()){
    const source=JSON.parse(await readFile(join(fixtures,key+'.original.take.json'),'utf8'))
    const entries=report.filter(x=>x.i===key)
    await at('library').selectOption(String(5+i))
    await wait('preview')
    await seek(26)
    assert(await pixels())
    assert(await at('v1').isDisabled())
    for(const row of entries){
      const stem=key+'-'+row.label
      const trial=JSON.parse(await readFile(join(fixtures,stem+'.take.json'),'utf8'))
      if(row.choice!=null){
        if(row.priorHits){
          await at('choice').selectOption('0')
          await click('preview');await wait('approve')
          assert((await at('summary').innerText()).includes('蒙皮相交 '+row.priorHits+' 帧'))
          await seek(0)
          await page.locator('[data-lane="19"]').click()
          assert.equal(+await at('scrub').inputValue(),row.first)
          assert.match(await at('detail').innerText(),/蒙皮与道具相交/)
          await snap(stem+'-before')
          await click('discard')
        }
        await at('choice').selectOption(String(row.choice))
      }
      await at('v2').fill(String(trial.native.active.offset[2]*100))
      await click('preview');await wait('approve')
      assert(await at('pack').isDisabled())
      assert(!await pixels())
      const summary=await at('summary').innerText()
      if(row.audit!=null)assert(summary.includes('播放器整帧实测，相交 '+row.audit+' 帧'))
      if(row.hits.length)assert(summary.includes('碰物 '+row.hits.length+' 帧'))
      else assert.doesNotMatch(summary,/碰物 [1-9]/)
      await snap(stem)
      if(movie){
        await shoot(stem+'-front',source,0)
        if(row.hits.length)await shoot(stem+'-back',source,1)
        await page.locator('[data-view="0"]').click()
      }
      await seek(26)
      await click('approve')
      const copy=await download(stem,row.copy)
      await click('undo');await wait('approve')
      assert(await pixels())
      await click('approve')
      await download(stem+'-undo',source.native.signature)
      if(row===entries.at(-1)){
        await at('open').setInputFiles(copy)
        await wait('preview')
        if(row.choice!=null){
          assert.equal(+await at('choice').inputValue(),row.choice)
          assert.match(await at('summary').innerText(),/播放器整帧实测/)
        }
        assert.equal(Number(await at('v2').inputValue()),trial.native.active.offset[2]*100)
        await at('v2').fill('900')
        await click('preview')
        assert(await page.locator('#status.bad').count())
        assert(await pixels())
        await at('v2').fill('0')
        await click('preview');await wait('approve')
        assert.match(await at('summary').innerText(),/碰物 [1-9]/)
        await click('discard')
        if(row.choice!=null){
          await at('v2').fill('-35')
          await click('preview');await wait('approve')
          assert.match(await at('summary').innerText(),/尚未实测蒙皮/)
          await click('discard')
        }
      }
      stats.clips.push({stem,summary,copy:row.copy,undo:true})
      console.log(stem,summary)
    }
  }
}
