/** Verify the player's actual clicks, archives and recovery. No editor hooks. */
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import {base} from './driver.mjs'
import {browser,page,log,save,btn,click,shot,preview,ready,decide,read,down,file,errors,video,
  startFilm,finish,hide} from './flora-tools.mjs'

const dialog=page.getByRole('dialog')
const title='窗边的下午茶'
const lane=process.argv[2]==='lane'
const name=lane?'途中歇脚':title
const choose=async(text,more=false)=>{
  await page.getByPlaceholder('查找场景对象').fill(text)
  const a=page.locator('.leafTitle').filter({hasText:text}).first()
  await a.click({modifiers:more?['Shift']:[]})
}
async function at(x,y){
  const box=await page.getByLabel('三维视口').boundingBox()
  await page.mouse.move(box.x+box.width*x,box.y+box.height*y,{steps:9})
  await page.waitForTimeout(video?650:170)
  await page.mouse.click(box.x+box.width*x,box.y+box.height*y)
  await ready()
}
async function review(){
  await click('收藏搭配')
  await ready()
  if(await page.locator('.notification.error').isVisible())throw Error(await page.locator('.notification.error').innerText())
  await dialog.waitFor({timeout:3000})
  assert.equal(await dialog.locator('li').count(),lane?2:10)
  await dialog.getByLabel('搭配名字').fill(name)
}
async function test(){
  if(video)await startFilm('play')
  await page.goto(base);await ready()
  const empty=await save('start')
  assert.equal(empty.nodes.length,0)
  await shot('00-blank')
  await click('逛逛作品')
  await dialog.getByRole('button').filter({hasText:lane?'鸣金渡':'听潮湾'}).click()
  await decide()
  const original=await save('source')
  await click('我的物件')
  if(lane){
    await choose('东南药箱')
    await click('我的物件');await choose('东南木桶',true)
  }else{
    await choose('蓝边珐琅杯')
    await click('聚焦所选')
  }
  await shot('01-pick')
  await review()
  await click('看背面');await shot('02-back')
  await click('取消收藏')
  assert.deepEqual(await save('cancel'),original)
  await review();await shot('03-review')
  await click('确认收藏');await ready()
  await btn('试放 '+name).waitFor({timeout:7000})
  await shot('04-shelf')
  const cardPath=await down('favorite.zaojing','导出搭配 '+name)
  const card=await read(cardPath)
  assert.equal(card.nodes.length,lane?2:10)
  assert.equal(card.title,name)
  if(!lane)assert.equal(card.assets.length,4)
  await click('关闭窗口')
  assert.deepEqual(await save('after-collect'),original)
  await click('新建工程');await decide();await hide()
  const blank=await save('fresh')
  await page.reload();await ready()
  await click('素材库');await click('我的搭配')
  await dialog.getByLabel('搜索我的搭配').fill(lane?'木桶':'珐琅杯')
  await click('试放 '+name);await ready()
  await shot('05-held')
  await at(.5,.42)
  if(lane){
    const note=page.locator('.notification.error')
    await note.waitFor({timeout:3000})
    assert.match(await note.innerText(),/悬空/)
    await shot('06-blocked')
    await page.getByLabel('各自落地').check()
    await at(.5,.42)
  }
  await preview();await shot('07-first')
  await click('对照原版');await ready()
  assert.ok(await btn('确认写入').isDisabled())
  assert.ok(!await btn('往前挪').isVisible())
  await shot('08-old');await click('返回预览')
  await decide(false)
  assert.deepEqual(await save('discard'),blank)
  const talk=page.getByLabel('场景指令')
  await talk.fill('想把'+name+'摆在这里')
  await shot('09-by-name')
  const panel=await page.locator('.composer').boundingBox(),buttons=await page.locator('.startChoices').boundingBox()
  assert.ok(panel.y+panel.height<=buttons.y)
  await page.locator('.setSuggestions button').filter({hasText:name}).click()
  await ready()
  if(lane)await page.getByLabel('各自落地').check()
  await at(.5,.42)
  await preview()
  for(const key of ['左转 15 度','往前挪','往右挪','右转 90 度']){
    const prior=await page.locator('.review').getAttribute('data-review')
    await click(key);await preview()
    assert.notEqual(await page.locator('.review').getAttribute('data-review'),prior)
  }
  await shot('10-adjusted')
  await decide()
  const a=await save('first')
  assert.equal(a.nodes.length,card.nodes.length)
  assert.ok(a.nodes.every(n=>!original.nodes.some(m=>n.id===m.id)))
  assert.equal(new Set(a.nodes.map(n=>n.group)).size,1)
  assert.deepEqual(a.assets,card.assets)
  const archive=unzipSync(await readFile(file('first.zaojing')))
  const from=unzipSync(await readFile(cardPath))
  for(const asset of card.assets){
    const f='media/'+asset.hash
    assert.deepEqual(archive[f],from[f])
  }
  const ids=new Set(a.nodes.map(n=>n.id))
  assert.ok(a.nodes.every(n=>!n.rest||ids.has(n.rest)))
  if(lane)assert.ok(a.nodes.every(n=>n.position[1]===0))
  await click('撤销 Ctrl+Z');await decide()
  assert.deepEqual(await save('undone'),blank)
  await click('重做 Ctrl+Y');await decide()
  assert.deepEqual(await save('redone'),a)
  if(!lane){
    await hide();await click('从上看')
    await click('素材库');await click('我的搭配')
    await click('试放 '+name);await ready()
    await at(.62,.46)
    await decide()
    const b=await save('twice')
    assert.equal(b.nodes.length,2*a.nodes.length)
    assert.deepEqual(b.assets,a.assets)
    assert.ok(b.nodes.every(n=>!n.rest||ids.has(n.rest)===ids.has(n.id)))
    assert.equal(new Set(b.nodes.map(n=>n.group)).size,2)
    await click('自由看');await hide()
    await click('拆开这组');await decide()
    const c=await save('split')
    assert.deepEqual(c.nodes.filter(n=>ids.has(n.id)),a.nodes)
    assert.ok(c.nodes.filter(n=>!ids.has(n.id)).every(n=>!n.group))
    await click('我的物件')
    await page.getByPlaceholder('查找场景对象').fill('珐琅杯')
    await page.locator('.leafTitle').filter({hasText:'珐琅杯'}).last().click()
    await click('聚焦所选')
    await page.getByRole('textbox',{name:'名称',exact:true}).fill('留给你的红茶')
    await page.getByText('精确调整位置、方向和大小',{exact:true}).click()
    const axis=page.getByLabel('相对位置 · mX',{exact:true})
    await axis.fill(String(Number(await axis.inputValue())+.01))
    await click('预览修改');await decide()
    const d=await save('edited')
    assert.deepEqual(d.nodes.filter(n=>ids.has(n.id)),a.nodes)
    assert.equal(d.nodes.filter(n=>n.name==='留给你的红茶').length,1)
    const cup=d.nodes.find(n=>n.name==='留给你的红茶')
    const previous=c.nodes.find(n=>n.id===cup.id)
    assert.ok(Math.abs(cup.position[0]-previous.position[0]-.01)<.00006)
    assert.deepEqual(d.nodes.filter(n=>n.id!==cup.id),c.nodes.filter(n=>n.id!==cup.id))
    await shot('11-edited')
    await page.reload();await ready()
    assert.deepEqual(await save('recovered'),d)
    await click('素材库');await click('我的搭配')
    await click('移出收藏 '+name);await click('确认移出收藏');await ready()
    await dialog.locator('input[type=file]').setInputFiles(cardPath);await ready()
    await click('确认收藏');await ready()
    await btn('试放 '+name).waitFor()
    await click('关闭窗口')
    assert.deepEqual(await save('after-import'),d)
    await page.locator('input[type=file][aria-label="打开工程"]').setInputFiles(file('edited.zaojing'))
    await decide()
    assert.deepEqual(await save('reopened'),d)
  }
  await shot('12-done')
  assert.deepEqual(errors,[])
  log.result={name,items:card.nodes.length,assets:card.assets.length,attached:a.nodes.filter(n=>n.rest).length}
  log.pass=true
}
try{await test()}catch(e){
  log.error=String(e).slice(0,560)
  await page.screenshot({path:file('failure.jpg')}).catch(()=>{})
  throw e
}finally{
  await finish().catch(e=>{log.videoError=e.message})
  await writeFile(file('trace.json'),JSON.stringify(log,null,2),{flag:'wx'})
  await browser.close()
}
