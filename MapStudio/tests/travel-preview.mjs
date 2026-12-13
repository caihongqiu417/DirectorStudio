/** Open an altered route in preview, compare to a confirmed route, discard.
 * Road and object data come from the supplied projects. No editor hooks. */
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {base,reports} from './driver.mjs'
import {record} from './record.mjs'
import {page,browser,btn,click,step,preview,decide,shot,ready,save,hide,file,down,log,errors,video} from './flora-tools.mjs'

const [id,testFile,other]=process.argv.slice(2)
let stop
async function check(name,canPass){
  if(!await btn('沿图中路线试走').isVisible())await click('试走')
  await click('沿图中路线试走')
  await btn('下载测量 JSON').waitFor({timeout:70000})
  const answer=JSON.parse(await readFile(await down(name+'.json','下载测量 JSON'),'utf8'))
  assert.equal(!!answer.forward,canPass,name)
  assert.equal(!!answer.reverse,canPass,name)
  if(!canPass){
    assert.ok(answer.examples.some(e=>e.reason==='overhead'))
    assert.ok((await page.locator('.inspector').innerText()).includes('净高不足'))
  }
  await shot(name)
  await hide()
  return answer
}
try{
  assert.ok(id&&testFile&&other,'Specify one shelf ID, the low-clearance file and a second work title')
  await page.goto(base)
  await ready()
  if(video)stop=await record(page,reports,'compare')
  await click('逛逛作品')
  const card=(await (await fetch(base+'/api/status')).json()).works.find(x=>x.id===id)
  await page.getByRole('dialog').getByRole('button').filter({hasText:card.title}).click()
  await decide()
  const initial=await save('initial')
  const before=await check('01-open',true)
  await page.locator('input[type=file][aria-label="打开工程"]').setInputFiles(testFile)
  const summary=await preview()
  assert.match(summary,/更改 \d+/)
  assert.doesNotMatch(summary,/新增 |移除 /)
  const blocked=await check('02-low',false)
  assert.equal(blocked.state,'预览')
  assert.ok(await btn('保存工程 Ctrl+S').isDisabled())
  await decide(false)
  const back=await check('03-back',true)
  assert.deepEqual(back.forward,before.forward)
  await click('逛逛作品')
  await page.getByRole('dialog').getByRole('button').filter({hasText:other}).click()
  await preview();await shot('04-switch')
  await decide(false)
  assert.deepEqual(await save('final'),initial)
  await step('切换作品只看预览，当前工程没有改变')
  if(errors.length)throw Error(errors.join(' '))
  log.pass=true
}catch(e){
  log.error=String(e).slice(0,320)
  await page.screenshot({path:file('failure.jpg')}).catch(()=>{})
  throw e
}finally{
  if(stop)await stop().catch(e=>{log.recordError=String(e)})
  await writeFile(file('trace.json'),JSON.stringify(log,null,2),{flag:'wx'})
  await browser.close()
}
