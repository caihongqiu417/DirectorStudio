/** Each case uses a fresh blank user project and ordinary asset upload. */
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {base,reports} from './driver.mjs'
import {page,browser,errors,log,click,shot,draw,open,save,decide,ready,preview,btn,snap,hide,startFilm,finish,video} from './flora-tools.mjs'
import {compile} from '../dist/sdk/index.js'
import assert from 'node:assert/strict'
const scenes=[['a','flora-spring1/close.png','poppy'],['b','flora-look/plume.jpg','silvergrass'],['c','flora-ridge1/close.png','poppy']]
try{
  await page.goto(base);await ready()
  const status=await (await page.request.get(base+'/api/status')).json()
  assert.ok(status.local&&status.vision)
  log.samples=[]
  if(video)await startFilm('reference')
  const original=await save('empty')
  for(const [id,name,expected] of scenes){
    if(id!=='a')await open(join(reports,'empty.zaojing'))
    const input=join(reports,'..',name)
    // Do not let a descriptive file name act as a label.
    await page.locator('input[aria-label="从参考图开始"]').setInputFiles({name:'参考'+id+(name.endsWith('png')?'.png':'.jpg'),mimeType:name.endsWith('png')?'image/png':'image/jpeg',buffer:await readFile(input)})
    await page.locator('.boardForm select').selectOption('asset')
    await shot(id+'-input')
    await click('预览参考图');await decide()
    await click('返回三维场景');await hide()
    const d=id==='c'?1:-1
    await draw([[d*.06,-.2],[d*.31,-.16],[d*.33,.1],[d*.05,.14]])
    await page.getByLabel('这次改什么').selectOption('plant')
    await page.getByLabel('场景指令').fill('在圈内种和参考图前景主体同品种、同颜色的一片花草，只选一种。')
    await shot(id+'-selection')
    const k=log.calls.length
    await click('生成预览')
    const facts=await preview()
    await shot(id+'-review')
    const replies=log.calls.slice(k)
    assert.ok(replies.length&&replies.every(c=>c.model===status.vision))
    await decide()
    const world=await save(id)
    assert.equal(world.nodes.length,1)
    const [bed]=world.nodes
    assert.equal(bed.body.assets.length,1)
    const site=compile(world)
    assert.ok(site.objects.length)
    const row={id,file:name,expected,actual:bed.body.assets[0],count:site.objects.length,facts}
    log.samples.push(row)
    console.log(row)
    assert.equal(original.nodes.length,0)
    await shot(id+'-choice')
  }
  await finish()
  assert.deepEqual(errors,[])
  log.ok=true
}catch(e){log.error=String(e);await snap('failure');throw e}
finally{
  await writeFile(join(reports,'trace.json'),JSON.stringify(log,null,2))
  await finish()
  await browser.close()
}
