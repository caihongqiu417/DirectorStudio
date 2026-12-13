/** Same in-app flow for indirect requests, an absent use and a negation. */
import {base} from './driver.mjs'
import {browser,page,save,btn,click,shot,decide,ready,errors,file,log,video,finish,startFilm} from './flora-tools.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const {cases}=JSON.parse(await readFile(new URL('./fixtures/sets-original.json',import.meta.url),'utf8'))
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
const info=await(await fetch(base+'/api/status')).json()
assert.ok(info.local&&info.ready)
log.model=info.model
log.cases=[]
try{
  if(video)await startFilm('play')
  await page.goto(base);await ready();await shot('00-start')
  const empty=await save('start')
  await click('挑一组搭配');await ready()
  const dialog=page.getByRole('dialog')
  const cards=dialog.locator('.setPick')
  assert.equal(await cards.count(),12)
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('dialog img')).every(i=>i.naturalWidth>0))
  await shot('01-shelf')
  for(const [i,{q,want}] of cases.entries()){
    await dialog.getByLabel('搜索我的搭配').fill(q)
    const start=Date.now()
    await click('帮我挑');await ready()
    const legend=await dialog.locator('.setLegend').innerText()
    assert.match(legend,/本机 AI 推荐/)
    const got=await cards.locator('strong').allTextContents()
    const row={q,ms:Date.now()-start,got,want,hit:want.length?want.includes(got[0]):!got.length,extra:got.filter(x=>!want.includes(x))}
    console.log(row);log.cases.push(row)
    await shot('02-case'+i)
  }
  await click('关闭窗口')
  assert.deepEqual(await save('unmodified'),empty)
  assert.deepEqual(errors,[])
  log.hit=log.cases.filter(x=>x.hit).length
  log.clean=log.cases.filter(x=>x.hit&&!x.extra.length).length
  log.pass=true
}catch(e){
  log.error=String(e).slice(0,450)
  await page.screenshot({path:file('failure.jpg')})
  throw e
}finally{
  await finish().catch(e=>{log.videoError=e.message})
  await writeFile(file('trace.json'),JSON.stringify(log,null,2),{flag:'wx'})
  await browser.close()
}
