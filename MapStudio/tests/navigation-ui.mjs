/** Exercise the real editor against an isolated ephemeral loopback server. */
import { fork } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { strFromU8, unzipSync } from 'fflate'
const root=process.env.NAV_REPORTS||join(tmpdir(),'Zaojing-dev','reports','navigation')
const out=join(root,'workbench')
process.env.MAP_REPORTS=out
await mkdir(out,{recursive:true})
const {start}=await import('./driver.mjs')
const server=fork(process.env.NAV_SERVER||'server/start.mjs',[],{windowsHide:true,env:{...process.env,ZAOJING_PORT:'0'}})
let client
try{
  const [{url}]=await once(server,'message')
  client=await start(1440,900)
  const {page,snap,errors}=client
  const btn=name=>page.getByRole('button',{name,exact:true})
  const ready=()=>page.locator('[data-ready=true]').waitFor({timeout:60000})
  const plan=page.locator('canvas[aria-label="通行俯视图"]')
  const report=btn('下载测量 JSON')
  async function open(name){
    await page.locator('input[aria-label="打开工程"]').setInputFiles(join(root,name,name+'.zaojing'))
    await page.locator('[data-review]').waitFor({timeout:60000})
    await ready()
    assert.equal(await report.count(),0,'stale report after opening another world')
    await btn('确认写入').click()
    await ready()
    await page.locator('[data-review]').waitFor({state:'detached',timeout:60000})
    if(!await plan.isVisible())await btn('试走').click()
    await plan.waitFor()
  }
  async function measure(name,x0,x1,z){
    const world=JSON.parse(await readFile(join(root,name,'world.json'),'utf8'))
    for(const x of [x0,x1]){
      const box=await plan.boundingBox()
      assert.ok(box)
      await plan.click({position:{x:box.width*(.5+x/world.terrain.span),y:box.height*(.5+z/world.terrain.span)}})
    }
    await report.waitFor({timeout:60000})
    await page.waitForTimeout(400)
    await snap(name+'-route')
    const [file]=await Promise.all([page.waitForEvent('download'),report.click()])
    const path=join(out,name+'-measured.json')
    await file.saveAs(path)
    const result=JSON.parse(await readFile(path,'utf8'))
    assert.equal(result.data.worldId,world.id)
    assert.equal(result.state,'已确认')
    assert.ok(result.forward&&result.reverse)
    assert.ok(result.forward.walk.maxError<=result.rules.radius)
    assert.ok(result.reverse.walk.maxError<=result.rules.radius)
    console.log(name,result.rules.mode,result.forward.length,result.forward.minWidth)
    return result
  }
  await page.goto(url)
  await ready()
  await open('town')
  const town=await measure('town',-20,20,0)
  assert.equal(town.rules.mode,'links')
  assert.ok(town.forward.minWidth<=4)
  await btn('交换起终点').click()
  await report.waitFor()
  await btn('清除测量').click()
  assert.equal(await report.count(),0)
  await btn('视角').click()
  for(const [index,name] of [['01','入口'],['02','回望']]){
    await page.locator('.inspector .listItem').filter({hasText:name}).click()
    await page.waitForTimeout(650)
    await snap('town-'+index)
  }
  await open('square')
  const square=await measure('square',-8,8,0)
  assert.equal(square.rules.mode,'square')
  assert.equal(square.directFailure.blocker,'wall')
  assert.ok(square.forward.detour>1)
  await btn('导出').click()
  const [pack]=await Promise.all([
    page.waitForEvent('download',{timeout:120000}),btn('跨引擎场景包').click(),
  ])
  const bundle=join(out,'square.zaojing.zip')
  await pack.saveAs(bundle)
  const files=unzipSync(await readFile(bundle),{filter:entry=>['manifest.json','navigation.json'].includes(entry.name)})
  assert.deepEqual(JSON.parse(strFromU8(files['navigation.json'])),square.data)
  const manifest=JSON.parse(strFromU8(files['manifest.json']))
  assert.equal(manifest.navigationSHA256,createHash('sha256').update(files['navigation.json']).digest('hex'))
  assert.deepEqual(manifest.markers.map(m=>m.id),['A','B'])
  assert.deepEqual(manifest.markers.map(m=>m.translation),[square.from,square.to])
  await btn('新建工程').click()
  await page.locator('[data-review]').waitFor()
  await ready()
  assert.equal(await report.count(),0)
  await btn('放弃预览').click()
  await ready()
  assert.deepEqual(errors,[])
  await writeFile(join(out,'checked.json'),JSON.stringify({town:town.forward.length,square:square.forward.length,
    markers:manifest.markers,navigationSHA256:manifest.navigationSHA256,errors},null,2))
} catch(e){
  await client?.snap('diagnostic')
  if(client)console.log((await client.page.locator('body').innerText()).slice(-1000))
  throw e
} finally{
  await client?.browser.close()
  if(server.connected)server.disconnect()
}
