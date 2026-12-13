import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {hash} from './recheck/replay.mjs'

export async function verifyDrive({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie}){
  const load=async file=>JSON.parse(await readFile(file,'utf8'))
  const report=await load(join(fixtures,'report.json'))
  assert(report.verified)
  const name='贴坡 · 用脚掌推物'
  for(const [i,values] of [[8,69],[0,75],[0,0]].entries()){
    const ref=await load(join(fixtures,i+'-finer.take.json'))
    const row=report.routes[i].outcomes.finer
    if(movie)await at('open').setInputFiles(join(fixtures,i+'-original.take.json'))
    else await at('library').selectOption('3')
    await wait('preview')
    await at('choice').selectOption({label:name})
    assert(await at('v1').isDisabled())
    // Film the same authored route on both sides. Separately exercise the
    // walk edit from the library when running without a capture.
    await at('v0').fill(String(movie?0:values[0]))
    await at('v2').fill(String(movie?0:values[1]))
    await click('preview');await wait('approve')
    assert(await at('save').isDisabled())
    const summary=await at('summary').innerText()
    const status=await at('status').innerText()
    console.log(i,summary,status)
    assert(status.includes('192 Hz'))
    assert(summary.includes('演员涉水 '+ref.frames.length+' 帧'))
    if(i===2)assert(summary.includes('碰布 21 帧'))
    else{
      assert(summary.includes('腿脚入盒'))
      const worst=row.targetShin
      await seek(worst.tick)
      const details=await at('detail').innerText()
      console.log(details)
      assert(details.includes((-worst.value).toFixed(2)+' 毫米'))
    }
    const stem='route-'+i
    await snap(stem)
    if(movie){
      await shoot(stem+'-front',ref,0)
      await shoot(stem+'-back',ref,1)
      await page.locator('[data-view="0"]').click()
    }
    await click('approve')
    assert(!(await at('choice').innerText()).includes(name))
    const event=page.waitForEvent('download')
    await click('save')
    const file=dest(stem+'.take.json')
    await (await event).saveAs(file)
    const saved=await load(file)
    for(const key of ['frames','systems','fps','bodies'])
      if(ref[key]||saved[key])assert.equal(hash(saved[key]),hash(ref[key]),key)
    await click('undo');await wait('approve')
    assert(await pixels())
    await click('approve')
    assert((await at('choice').innerText()).includes(name))
    await at('open').setInputFiles(file)
    await wait('preview')
    assert(!(await at('choice').innerText()).includes(name))
    for(const t of [123,24,7,37,0]){await seek(t);assert(await pixels())}
    stats.clips.push({stem,summary,status,sameRoute:movie,verifiedAgainst:hash(ref.systems),undo:true,reopened:true})
  }
}
