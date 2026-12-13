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
    await page.goto(url)
    const choose=page.locator('input[accept*=".zaojing"]').first()
    await choose.waitFor({state:'attached'})
    const ready=()=>page.locator('.app[data-ready=true]').waitFor()
    await ready()
    await choose.setInputFiles(join(out,'scene.zaojing'))
    const confirm=page.locator('[aria-label="确认写入"],[title="确认写入"]').first()
    await confirm.waitFor()
    console.log((await text()).slice(-550))
    await ready()
    await page.locator('button[aria-label="看布局"]').click({force:true})
    await page.locator('button[aria-label="从上看"]').click({force:true})
    await confirm.click({force:true})
    await confirm.waitFor({state:'detached'})
    await page.locator('.projectTitle',{hasText:'听潮湾'}).waitFor()
    await ready()
    const link=page.waitForEvent('download',{timeout:480000})
    await page.locator('button[aria-label="保存工程 Ctrl+S"]').click({force:true})
    await (await link).saveAs(join(out,'reopened.zaojing'))
    const load=file=>JSON.parse(strFromU8(unzipSync(readFileSync(join(out,file)))['world.json']))
    assert.deepEqual(load('reopened.zaojing'),load('scene.zaojing'))
    console.log('roundtrip ok')
    await ready()
    await shot('workbench')
  }catch(e){
    console.log((await text()).slice(-750))
    await shot('public-fail')
    throw e
  }
}
