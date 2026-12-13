import {join} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
export async function check(page,url,out){
  const text=()=>page.locator('body').innerText()
  const shot=async name=>page.screenshot({path:join(out,name+'.jpg'),quality:92,timeout:120000})
  try{
    await page.setViewportSize({width:1088,height:700})
    page.setDefaultTimeout(480000)
    // Keep the public app unmodified. Advance its two-frame action barriers
    // explicitly so SwiftShader does not continuously redraw during ZIP I/O.
    const epoch=new Date('2026-12-13T12:00:00Z')
    await page.clock.install({time:epoch})
    await page.clock.pauseAt(new Date(epoch.getTime()+1000))
    await page.goto(url,{waitUntil:'domcontentloaded'})
    const choose=page.locator('input[accept*=".zaojing"]').first()
    await choose.waitFor({state:'attached'})
    const ready=async()=>{
      await page.clock.runFor(48)
      const end=Date.now()+240000
      while(!await page.locator('.app[data-ready=true]').count()){
        if(Date.now()>end)throw Error('工作台未就绪')
        await page.waitForTimeout(500)
      }
    }
    await ready()
    await choose.setInputFiles(join(out,'scene.zaojing'))
    const confirm=page.locator('[aria-label="确认写入"],[title="确认写入"]').first()
    await ready()
    await confirm.waitFor()
    console.log((await text()).slice(-550))
    await page.clock.runFor(24)
    await confirm.click({force:true})
    await ready()
    await confirm.waitFor({state:'detached'})
    await page.locator('.projectTitle',{hasText:'听潮湾'}).waitFor()
    const link=page.waitForEvent('download',{timeout:240000})
    await page.locator('button[aria-label="保存工程 Ctrl+S"]').click({force:true})
    await page.clock.runFor(48)
    await (await link).saveAs(join(out,'reopened.zaojing'))
    const load=file=>JSON.parse(strFromU8(unzipSync(readFileSync(join(out,file)))['world.json']))
    assert.deepEqual(load('reopened.zaojing'),load('scene.zaojing'))
    console.log('roundtrip ok')
    await page.clock.runFor(24)
    await shot('workbench')
  }catch(e){
    console.log((await text()).slice(-750))
    await shot('public-fail')
    throw e
  }
}
