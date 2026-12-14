import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {hash} from '../recheck/replay.mjs'

export async function verifyKnee({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie,prior}){
  const read=async path=>JSON.parse(await readFile(path,'utf8'))
  const ref=await read(join(fixtures,'report.json'))
  assert(ref.verified)
  const download=async stem=>{
    const event=page.waitForEvent('download')
    await click('save')
    const file=dest(stem+'.take.json')
    await (await event).saveAs(file)
    return file
  }
  const history=async key=>{
    await click(key)
    await wait('approve')
    assert(await at('save').isDisabled())
    await click('approve')
  }
  for(const row of ref.routes){
    const i=row.index
    const path=join(prior,'route-'+i+'.take.json')
    const source=await read(path)
    const expected=await read(join(fixtures,i+'-placement.take.json'))
    await at('open').setInputFiles(path)
    await wait('preview')
    assert.match(await at('choice').locator('option:checked').innerText(),/调整膝盖/)
    const before=await at('summary').innerText()
    assert(before.includes('演员涉水 124 帧'))
    // Cancel an in-flight worker. Neither a stale result nor a proposal
    // should survive to affect the next preview.
    await click('preview')
    await click('discard')
    assert.equal(await at('revision').innerText(),'V0')
    assert(await at('approve').isDisabled())
    await click('preview')
    if(!row.strength){
      await wait('preview')
      assert.match(await at('status').innerText(),/没有进入箱体/)
      assert(await at('approve').isDisabled())
      assert.equal(await at('summary').innerText(),before)
      assert.equal(hash(await read(await download('unchanged-'+i))),hash(source))
      assert(before.includes('碰布 21 帧'))
      await seek(31)
      await snap('untouched-'+i)
      stats.clips.push({i,unchanged:true,before})
      continue
    }
    await wait('approve')
    for(const key of ['save','open','library','undo'])assert(await at(key).isDisabled())
    const summary=await at('summary').innerText(),status=await at('status').innerText()
    assert(status.includes(row.strength*100+'%'))
    assert(summary.includes((-row.selected.targetShin.value).toFixed(2)+' 毫米'))
    assert(summary.includes((-row.selected.targetSole.value).toFixed(2)+' 毫米'))
    assert.equal(await at('left').innerText(),'已确认 · 调整前')
    console.log(i,summary,status)
    await seek(row.selected.targetShin.tick)
    assert(!await pixels())
    await snap('knee-'+i)
    await seek(0)
    await click('legView')
    assert.equal(Number(await at('scrub').inputValue()),row.selected.targetShin.tick)
    await page.locator('[data-view="1"]').click()
    await snap('knee-'+i+'-close')
    await page.locator('[data-view="3"]').click()
    await snap('knee-'+i+'-side')
    await click('legView')
    await page.locator('[data-view="0"]').click()
    if(movie){
      await shoot('knee-'+i+'-front',source,0)
      await shoot('knee-'+i+'-back',source,1)
      await page.locator('[data-view="0"]').click()
    }
    await click('approve')
    const file=await download('knee-'+i)
    const saved=await read(file)
    assert.equal(hash(saved.frames),hash(expected.frames))
    assert.equal(hash(saved.systems),hash(source.systems))
    assert.equal(saved.metadata.kneeAdjustment.strength,row.strength)
    assert(!(await at('choice').innerText()).includes('调整膝盖'))
    await history('undo')
    assert.equal(hash(await read(await download('undo-'+i))),hash(source))
    await history('redo')
    assert.equal(hash(await read(await download('redo-'+i))),hash(saved))
    await at('open').setInputFiles(file)
    await wait('preview')
    for(const t of [123,36,8,0]){
      await seek(t)
      assert(await pixels())
    }
    assert((await at('summary').innerText()).includes('最大小腿穿入'))
    assert(!(await at('choice').innerText()).includes('调整膝盖'))
    await at('choice').selectOption({index:await at('choice').evaluate(s=>Array.from(s.options).findIndex(o=>o.text.startsWith('走位 · ')))})
    await at('v0').fill(i?'8':'-8')
    await at('v2').fill(i?'-6':'6')
    await click('preview')
    await wait('approve')
    assert(!(await at('summary').innerText()).includes('最大小腿穿入'))
    await click('approve')
    assert((await at('choice').innerText()).includes('调整膝盖'))
    const moved=await read(await download('moved-'+i))
    const match=await read(join(prior,'route-'+(1-i)+'.take.json'))
    assert(!moved.metadata.kneeAdjustment)
    const actor=s=>s.actors.find(a=>a.id===source.metadata.grade.id)
    for(const [tick,f] of moved.frames.entries())for(const key of ['LeftShin','RightShin','Pelvis']){
      const p=actor(f).joints[key],q=actor(match.frames[tick]).joints[key]
      assert(Math.hypot(...p.map((n,k)=>n-q[k]))<1e-7)
    }
    stats.clips.push({i,summary,status,hash:hash(saved),undo:true,redo:true,reopened:true,reblocked:true})
  }
}
