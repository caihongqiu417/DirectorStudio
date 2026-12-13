import {start,base,reports} from './driver.mjs'
import {record} from './record.mjs'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {unzipSync,strFromU8} from 'fflate'

// Repeat the saved approach using only the editor, then return by a second route.
const {browser,page,errors,snap}=await start(1920,1080)
const click=async name=>page.getByRole('button',{name,exact:true}).first().click({timeout:15000})
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:120000})
const wait=ms=>page.waitForTimeout(ms)
const advance=async ms=>{await page.keyboard.down('w');await wait(ms);await page.keyboard.up('w')}
const turn=async (distance,steps)=>{
  await page.mouse.move(1440,555)
  await page.mouse.down()
  for(let i=1;i<=steps;i++){await page.mouse.move(1440-distance*i/steps,555);await wait(20)}
  await page.mouse.up()
}
let stop
try{
  const file=join(reports,'mountain.zaojing')
  const saved=JSON.parse(strFromU8(unzipSync(await readFile(file))['world.json']))
  await page.goto(base);await ready()
  await page.locator('input[aria-label="打开工程"]').setInputFiles(file)
  await page.locator('[data-review]').waitFor({timeout:120000});await ready()
  await click('确认写入');await page.locator('[data-review]').waitFor({state:'detached'});await ready()
  await click('试走')
  const map=await page.getByLabel('通行俯视图').boundingBox()
  for(const z of [10,-10]){
    await page.mouse.click(map.x+map.width*.5,map.y+map.height*(.5+z/saved.terrain.span))
    await wait(300)
  }
  const [dl]=await Promise.all([page.waitForEvent('download',{timeout:50000}),click('下载测量 JSON')])
  const result=join(reports,'passage-fixed.json')
  await dl.saveAs(result)
  const path=JSON.parse(await readFile(result,'utf8'))
  console.log(path.forward.points.length,path.forward.points[36])
  await snap('passage-fixed')
  await click('收起右栏')
  if(process.env.REEXPORT==='1'){
    await click('导出')
    const [scene]=await Promise.all([page.waitForEvent('download',{timeout:180000}),click('跨引擎场景包')])
    await scene.saveAs(join(reports,'exchange-lit.zip'))
  }
  if(process.env.RECORD==='1'){
    await click('走进去')
    await page.keyboard.press('Tab');await wait(400)
    stop=await record(page,reports,'walk')
    await wait(900);await advance(8100);await wait(400)
    await turn(849,60);await wait(650)
    await snap('walk-return')
    await advance(8100);await wait(650)
    await turn(849,60);await wait(650)
    await page.keyboard.down('d');await wait(2720);await page.keyboard.up('d')
    await wait(300);await advance(10000)
    await turn(670,55);await wait(1100)
    await snap('walk-side')
    const finish=stop;stop=undefined;await finish()
  }
  assert.deepEqual(errors,[])
}catch(error){
  console.log((await page.locator('body').innerText()).slice(-850));await snap('walk-fail');throw error
}finally{
  if(stop)await stop()
  await browser.close()
}
