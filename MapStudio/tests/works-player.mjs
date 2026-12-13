/** Visible actions only. Run with a fresh MAP_REPORTS and an optional work ID. */
import {base,reports} from './driver.mjs'
import {record} from './record.mjs'
import {page,browser,step,save,read,file,errors,log,shot,click,preview,ready,hide,decide,video,btn,down} from './flora-tools.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'

let stop
try{
  const {works}=await (await fetch(base+'/api/status')).json()
  const id=process.argv[2]??works[0].id,card=works.find(x=>x.id===id)
  assert.ok(card)
  const original=await (await fetch(base+'/api/works/'+id+'.zaojing')).arrayBuffer()
  await writeFile(file('source.zaojing'),new Uint8Array(original),{flag:'wx'})
  const before=await read(file('source.zaojing'))
  const members=unzipSync(new Uint8Array(original))
  const routes=members['navigation.json']
  async function travel(name,reverse=false){
    await click(reverse?'交换起终点':'沿图中路线试走')
    await btn('下载测量 JSON').waitFor({timeout:60000})
    const saved=await down(name+'.json','下载测量 JSON')
    const report=JSON.parse(await readFile(saved,'utf8'))
    assert.equal(report.data.worldId,before.id)
    assert.ok(report.forward&&report.reverse)
    assert.ok(report.forward.walk.maxError<report.rules.radius)
    assert.deepEqual(report.data.markers.map(m=>m.id),JSON.parse(new TextDecoder().decode(routes)).markers.map(m=>m.id))
    await shot(name)
    return report
  }
  if(video)stop=await record(page,reports,'play')
  if(!process.env.DIRECT){
    await page.goto(base);await ready();await shot('00-empty')
    const empty=await save('empty')
    assert.equal(empty.nodes.length,0)
    await click('逛逛作品')
    const dialog=page.getByRole('dialog')
    await dialog.locator('img').first().waitFor()
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('dialog img')).every(i=>i.naturalWidth>0))
    assert.equal(await dialog.locator('img').count(),works.length)
    await shot('01-shelf')
    await dialog.getByRole('button').filter({hasText:card.title}).click()
    await preview();await shot('02-preview')
    await decide(false)
    assert.deepEqual(await save('untouched'),empty)
    await click('逛逛作品')
    await dialog.getByRole('button').filter({hasText:card.title}).click()
  }else await page.goto(base+'/?work='+encodeURIComponent(id))
  const label=await preview()
  assert.ok(label.includes(before.title))
  await shot('03-before');await decide();await shot('04-open')
  const opened=await save('opened')
  assert.deepEqual(opened,before)
  if(routes){
    await click('试走')
    const out=await travel('out'),back=await travel('back',true)
    assert.deepEqual(back.from,out.to)
    assert.deepEqual(back.to,out.from)
    assert.equal(back.forward.length,out.reverse.length)
    await hide()
  }
  const hour=opened.sky.hour===21?7:21
  await click('环境设置');await click(hour===21?'夜晚':'清晨')
  await click('预览环境');await preview();await hide();await shot('05-light')
  await decide(true);await shot('06-after')
  const changed=await save('edited')
  assert.equal(changed.sky.hour,hour)
  assert.deepEqual(changed.nodes,opened.nodes)
  const again=await (await fetch(base+'/api/works/'+id+'.zaojing')).arrayBuffer()
  assert.deepEqual(again,original)
  await step('另存副本，原文件逐字节不变')
  if(stop){const flush=stop;stop=undefined;await flush()}
  await page.reload();await ready()
  assert.equal(await page.locator('[data-review]').count(),0)
  assert.deepEqual(await save('reopened'),changed)
  const saved=unzipSync(await readFile(file('reopened.zaojing')))
  assert.deepEqual(Object.keys(saved).sort(),Object.keys(members).sort())
  for(const name of Object.keys(members)){
    if(name!=='world.json')assert.ok(Buffer.from(members[name]).equals(saved[name]),name)
  }
  if(routes){
    await click('试走')
    const later=await travel('after-reopen')
    assert.equal(later.forward.length,JSON.parse(await readFile(file('out.json'),'utf8')).forward.length)
  }
  await shot('07-reopen')
  assert.deepEqual(errors,[])
  log.result={title:changed.title,nodes:changed.nodes.length,before:opened.sky.hour,after:hour}
  log.pass=true
}catch(e){
  log.error=String(e).slice(0,500)
  await page.screenshot({path:file('failure.jpg')}).catch(()=>{})
  throw e
}finally{
  if(stop)await stop().catch(()=>{})
  await writeFile(file('trace.json'),JSON.stringify(log,null,2),{flag:'wx'})
  await browser.close()
}
