import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {sha} from './pack.mjs'

export async function verifyRehearsal({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie}){
  const load=async file=>JSON.parse(await readFile(join(fixtures,file+'.json'),'utf8'))
  const rows=await load('report')
  async function download(name,expected){
    const ready=page.waitForEvent('download',{timeout:30000})
    await click('pack')
    const d=await ready
    const file=dest(name+'.directorpack')
    await d.saveAs(file)
    await wait('open')
    assert.equal(await sha(await readFile(file)),expected)
    return file
  }
  for(const row of rows.slice(0,2)){
    const {i,choice,copy,original,flags}=row
    const source=await load(i+'.original.take')
    if(i){
      await at('library').selectOption(String(i))
      await wait('preview')
    }
    if(row.prior){
      await at('choice').selectOption(String(row.priorChoice))
      await click('preview');await wait('approve')
      const issue=source.native.samples[row.priorChoice].frames.findIndex(f=>f.channels?.surfaces?.handPairs>0)
      assert(issue>=0)
      await seek(issue)
      assert.match(await at('detail').innerText(),/两手相交/)
      await snap(i+'-before')
      await click('discard')
    }
    if(row.crossing){
      await at('choice').selectOption(String(row.crossing.prior))
      await click('preview');await wait('approve')
      const text=await at('summary').innerText()
      assert(text.includes('需复核 0 帧'))
      assert(text.includes(new Set(row.crossing.issues.map(r=>r.tick)).size+' 段需查'))
      await seek(0)
      for(const {tick,lane} of row.crossing.issues){
        await page.locator('[data-lane="'+lane+'"]').click()
        assert((await at('detail').innerText()).includes('第 '+tick+'→'+(tick+1)+' 帧'))
        await snap(i+'-interval-'+tick)
      }
      await click('discard')
      assert(!(await at('summary').innerText()).includes('帧间线性检查'))
    }
    await at('choice').selectOption(String(choice))
    await click('preview');await wait('approve')
    const summary=await at('summary').innerText()
    if(row.linear)assert(summary.includes('帧间线性检查 '+row.linear.total+' 段，0 段需查'))
    assert(summary.includes('需复核 '+flags.length+' 帧'))
    await seek(row.prior?source.native.samples[row.priorChoice].frames.findIndex(f=>f.channels?.surfaces?.handPairs>0):flags[0]??6)
    if(flags.length)assert.match(await at('detail').innerText(),/两手相交/)
    if(row.prior)assert.doesNotMatch(await at('detail').innerText(),/两手相交/)
    await snap(i+'-hand')
    if(movie){
      await shoot(i+'-front',source,0)
      await shoot(i+'-back',source,1)
      await page.locator('[data-view="0"]').click()
    }
    await seek(48);assert(!await pixels())
    await click('approve')
    const saved=await download(i+'-avoid',copy)
    await click('undo');await wait('approve')
    assert(await pixels())
    await click('approve')
    await download(i+'-undo',original)
    await at('open').setInputFiles(saved)
    await wait('preview')
    await seek(48);assert(await pixels())
    assert((await at('summary').innerText()).includes('需复核 '+flags.length+' 帧'))
    if(row.linear)assert((await at('summary').innerText()).includes('帧间线性检查 '+row.linear.total+' 段，0 段需查'))
    stats.clips.push({i,summary,copy,undo:true,reopened:true})
    console.log(i,summary)
  }
  const route=rows.at(-1)
  await at('library').selectOption('3')
  await wait('preview')
  await at('choice').selectOption({label:'走位 · 试走另一条路线'})
  for(let i=0;i<3;i++)assert.equal(+await at('v'+i).inputValue(),route.value[i]*100)
  await click('preview');await wait('approve')
  const summary=await at('summary').innerText()
  assert(summary.includes('碰物 '+route.hits+' 帧'))
  await seek(route.tick)
  assert((await at('detail').innerText()).includes(route.details[0]))
  await snap('route')
  await click('approve')
  assert(!(await at('choice').innerText()).includes('试走另一条路线'))
  await click('undo');await wait('approve');assert(await pixels())
  await click('approve')
  assert((await at('choice').innerText()).includes('试走另一条路线'))
  stats.route={summary,undo:true}
  console.log(summary)
}
