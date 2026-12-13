import {record} from '../../tests/record.mjs'
import {join} from 'node:path'
import {writeFileSync,readFileSync} from 'node:fs'
import {unzipSync,strFromU8} from 'fflate'
import assert from 'node:assert/strict'
export async function trial(page,url,out){
  const events=[]
  const wait=async()=>{
    await page.locator('body[data-ready=yes]').waitFor({timeout:360000})
    await page.waitForTimeout(420)
    const error=await page.locator('body').getAttribute('data-error')
    if(error)throw Error(error)
  }
  const shot=async label=>{
    await wait()
    const message=await page.locator('output').innerText()
    console.log(label,message)
    events.push({label,message,ms:Date.now()})
    writeFileSync(join(out,'ui.json'),JSON.stringify(events,null,2))
    await page.screenshot({path:join(out,'ui-'+label+'.jpg'),quality:91})
  }
  const click=async id=>{
    await page.locator('#'+id).click({timeout:40000})
    await wait()
  }
  const save=async name=>{
    const saved=page.waitForEvent('download')
    await click('save')
    const file=join(out,name+'.zaojing')
    await (await saved).saveAs(file)
    return JSON.parse(strFromU8(unzipSync(readFileSync(file))['world.json']))
  }
  await page.goto(url+'bay.html',{waitUntil:'domcontentloaded'})
  try{
    await shot('begin')
    console.log(await page.locator('#picks').innerText())
    await page.locator('#views').selectOption('2')
    await shot('table')
    const stop=await record(page,out,'interaction')
    try{
      await page.locator('#extra-cup').hover()
      await page.waitForTimeout(1150)
      await click('extra-cup')
      await shot('added')
      await page.waitForTimeout(1100)
      await click('compare')
      await shot('before')
      await page.waitForTimeout(1200)
      await click('compare')
      await page.waitForTimeout(1100)
      await click('confirm')
      await shot('yes')
      await page.waitForTimeout(800)
    }finally{await stop()}
    const after=await save('ui-added')
    assert.equal(after.nodes.filter(n=>n.rest==='tea').length,8)
    await click('previous')
    await click('confirm')
    await shot('undo')
    const restored=await save('ui-restored')
    assert.equal(restored.nodes.filter(n=>n.rest==='tea').length,7)
    await page.locator('#decor').selectOption('flowers')
    await page.locator('#change').selectOption('vase')
    await click('swap');await shot('swap')
    await click('cancel')
    // Test data in normalized screen coordinates for saved overhead shot 09.
    await page.locator('#views').selectOption('8')
    await wait()
    await click('line')
    const bounds=await page.locator('canvas').boundingBox()
    for(const [x,y] of [[.09963,.14562],[.49357,.08843]])
      await page.mouse.click(bounds.x+bounds.width*x,bounds.y+bounds.height*y)
    await shot('line')
    assert.equal(await page.locator('body').getAttribute('data-review'),'yes')
    await click('confirm')
    const withPath=await save('ui-path')
    assert.equal(withPath.nodes.filter(n=>n.body.kind==='path').length,restored.nodes.filter(n=>n.body.kind==='path').length+1)
    await click('previous')
    await click('confirm')
    await click('move');await shot('close')
    await click('turn');await shot('turn')
    await click('cancel')
    await click('edge');await shot('edge')
    await click('confirm')
    await page.locator('#views').selectOption('1')
    await shot('garden')
    await click('pave');await shot('stone')
    await click('confirm')
    const paved=await save('ui-harbour')
    assert.equal(paved.nodes.find(n=>n.id==='gate').body.surface,'paving')
    assert.notDeepEqual(paved.nodes.find(n=>n.id==='tea').position,restored.nodes.find(n=>n.id==='tea').position)
  }catch(e){
    console.log((await page.locator('body').innerText()).slice(-500))
    await page.screenshot({path:join(out,'ui-fail.jpg')})
    throw e
  }
}
