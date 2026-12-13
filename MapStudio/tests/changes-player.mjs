/** Exercise the production workbench. The first few turns deliberately have
 * no dimensions, coordinates, item counts or named catalogue models. */
import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {base} from './driver.mjs'
import {log,file,page,browser,btn,click,ready,shot,snap,errors,preview,decide,save,open,hide,startFilm,video,finish} from './flora-tools.mjs'

const rev=()=>page.locator('.app').getAttribute('data-rev')
const token=()=>page.locator('[data-review]').getAttribute('data-review')
const choices=()=>page.locator('.alternatives button[aria-pressed]').filter({has:page.locator('b')})
const instruction=page.getByLabel('场景指令',{exact:true})
async function propose(key,text){
  const before=await rev()
  await instruction.fill(text)
  await shot(key+'-request')
  await click('生成预览')
  await ready()
  if(await page.locator('.clarify').isVisible())throw Error(await page.locator('.clarify').innerText())
  await preview();await shot(key)
  assert.equal(await rev(),before)
}
async function switchTo(index,key){
  const before=await rev(),old=await token()
  await choices().nth(index).click({timeout:5000})
  await ready()
  await preview()
  assert.notEqual(await token(),old)
  assert.equal(await rev(),before)
  assert.equal(await choices().nth(index).getAttribute('aria-pressed'),'true')
  await shot(key)
}
async function revise(key,text){
  const before=await rev(),old=await token()
  await page.getByLabel('继续修改预览').fill(text)
  await shot(key+'-request')
  await click('继续预览');await ready()
  if(await page.locator('.clarify').isVisible())throw Error(await page.locator('.clarify').innerText())
  await preview();await shot(key)
  assert.notEqual(await token(),old)
  assert.equal(await rev(),before)
}
try{
  await page.goto(base);await ready()
  if(video)await startFilm('ideas')
  await shot('00-empty')
  const original=await save('empty')
  assert.equal(original.nodes.length,0)
  await propose('01-options','这儿也太空了')
  assert.ok(await choices().count()>1)
  await switchTo(1,'02-next')
  await revise('03-weather','我想让天有点阴森，别弄黑')
  await click('回到上一轮');await preview();await shot('04-back')
  assert.equal(await choices().nth(1).getAttribute('aria-pressed'),'true')
  await click('返回下一轮');await preview();await shot('04-forward')
  await click('回到上一轮');await preview()
  await click('对照原版');await ready();await shot('05-before')
  assert.ok(await btn('确认写入').isDisabled())
  await click('返回预览');await ready();await decide(false)
  assert.deepEqual(await save('discarded'),original)

  await click('从上看')
  await propose('06-road','有条小路就好了')
  if(await choices().count()<2){
    const old=await token()
    await click('再来一种');await ready();await preview();await shot('06-another')
    assert.notEqual(await token(),old)
    assert.equal(await rev(),'0')
    await switchTo(0,'06-original')
  }
  assert.ok(await choices().count()>=2)
  await switchTo(1,'07-other')
  await revise('08-bend','再绕点吧')
  await decide()
  assert.equal(await rev(),'1')
  const road=await save('bends')
  assert.equal(road.nodes.length,1)
  const [path]=road.nodes
  assert.equal(path.body.kind,'path')
  assert.ok(path.body.points.length>=3)
  assert.deepEqual(road.sky,original.sky)
  await click('撤销 Ctrl+Z');await decide()
  assert.deepEqual(await save('undone'),original)
  await click('重做 Ctrl+Y');await decide()
  assert.deepEqual(await save('redone'),road)

  await hide();await click('圈选  L');await click('绘制地表')
  const rect=await page.getByLabel('三维视口').boundingBox()
  const xy=([u,v])=>[rect.x+rect.width*u,rect.y+rect.height*v]
  const ring=[[.32,.35],[.4,.34],[.42,.55],[.33,.58],[.32,.35]]
  await page.mouse.move(...xy(ring[0]));await page.mouse.down()
  for(const p of ring.slice(1))await page.mouse.move(...xy(p),{steps:9})
  await page.mouse.up()
  await btn('在笔迹上分布资产').waitFor({timeout:6000})
  await propose('09-ink','')
  await decide()
  const planted=await save('placed')
  assert.deepEqual(planted.nodes[0],path)
  assert.ok(planted.nodes.length>1)
  await page.keyboard.press('Escape')
  await click('自由看');await shot('10-built')
  await open(file('placed.zaojing'));await shot('11-reopened')
  assert.deepEqual(await save('reopened'),planted)
  assert.deepEqual(errors,[])
  log.pass=true
}catch(e){
  await snap('error');console.log((await page.locator('main').innerText()).slice(-500));throw e
}finally{
  await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2))
  try{await finish()}finally{await browser.close()}
}
