import {start,reports,base} from './driver.mjs'
import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import {unzipSync,strFromU8} from 'fflate'
import assert from 'node:assert/strict'

// A first-time user has no model and knows no editor shortcuts. Keep the
// generic drawing tool available for a separate intention after rejection.
const {browser,page,snap,errors}=await start(1280,720)
const click=text=>page.getByText(text,{exact:true}).filter({visible:true}).first().click({timeout:10000})
const canvas=page.locator('main>canvas')
const ready=()=>page.locator('[data-ready=true]').waitFor({timeout:90000})
async function draw(){
  const b=await canvas.boundingBox()
  await page.mouse.move(b.x+b.width*.42,b.y+b.height*.64)
  await page.mouse.down()
  await page.mouse.move(b.x+b.width*.5,b.y+b.height*.47,{steps:9})
  await page.mouse.move(b.x+b.width*.61,b.y+b.height*.32,{steps:10})
  await page.mouse.up()
}
const review=async()=>{
  await page.locator('[data-review]').waitFor({timeout:60000});await ready()
  assert.equal(await page.getByRole('button',{name:'保存工程 Ctrl+S'}).isDisabled(),true)
}
try{
  await page.route('**/api/status',r=>r.fulfill({json:{ready:false,local:false}}))
  await page.goto(base)
  await ready()
  assert.equal(await page.getByLabel('场景指令').count(),0)
  assert.equal(await page.getByRole('button',{name:'生成预览'}).count(),0)
  await snap('no-model')
  await click('画条路')
  await draw()
  await review()
  await snap('road-preview')
  await click('原版');await ready()
  await click('返回预览');await ready()
  await click('放弃');await ready()
  assert.equal(await page.locator('.app').getAttribute('data-rev'),'0')
  await click('河道');await review()
  await click('确认修改');await ready()
  assert.equal(await page.locator('.app').getAttribute('data-rev'),'1')
  const [event]=await Promise.all([page.waitForEvent('download'),click('保存')])
  const file=join(reports,'first-river.zaojing')
  await event.saveAs(file)
  const w=JSON.parse(strFromU8(unzipSync(await readFile(file))['world.json']))
  assert.deepEqual(w.nodes.map(n=>n.body.use),['river'])
  await snap('river-confirmed')
  assert.deepEqual(errors,[])
  console.log('no model, one drag, rejected road, saved river')
}catch(e){await snap('road-failure');console.log((await page.locator('body').innerText()).slice(-960));throw e}
finally{await browser.close()}
