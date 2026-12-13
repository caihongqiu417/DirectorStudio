import {start,reports,base} from './driver.mjs'
import {record} from './record.mjs'
import {join} from 'node:path'
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

const {browser,page,snap,errors}=await start(1366,768)
const btn=name=>page.getByRole('button',{name,exact:true}).first()
const ready=async()=>page.locator('.app[data-ready=true]').waitFor({timeout:120000})
const review=async()=>{await page.locator('[data-review]').waitFor({timeout:120000});await ready()}
const panel=page.getByLabel('本机试画')
let finish
try{
  await page.goto(base);await ready()
  await page.locator('[aria-label="打开工程"][type=file]').setInputFiles(process.argv[2])
  await review();await btn('确认写入').click();await ready()
  const events=[]
  page.on('response',r=>{if(r.url().endsWith('/api/frame'))events.push({t:Date.now(),status:r.status()})})
  await btn('看材质').click()
  await btn('AI 试画').click()
  await panel.waitFor({timeout:150000})
  await snap('live-material')
  finish=await record(page,reports,'monitor')
  await btn('走进去').click()
  await panel.waitFor({timeout:60000})
  await page.keyboard.down('w')
  await page.waitForTimeout(6500)
  await page.keyboard.up('w')
  await snap('live-walk')
  await btn('多些变化').click();await page.waitForTimeout(1200)
  await btn('看布局').click();await page.waitForTimeout(1300)
  await snap('live-block')
  await btn('关闭试画').click()
  await page.waitForTimeout(400)
  const stop=finish;finish=undefined;await stop()
  assert.equal(await panel.count(),0)
  assert.equal(await page.locator('.app').getAttribute('data-rev'),'0')
  assert.ok(events.filter(e=>e.status===200).length>=5)
  await writeFile(join(reports,'monitor-ui.json'),JSON.stringify(events,null,2))
  console.log('live frames',events.filter(e=>e.status===200).length)
  assert.deepEqual(errors,[])
}catch(e){await snap('live-error');throw e}
finally{if(finish)await finish();await browser.close()}
