/** Review the AI-generated route at human height. Change one weather knob
 * in preview, cancel, check an independent saved copy, then walk normally. */
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {compile,readWorld} from '../dist/sdk/index.js'
import {base,start,reports} from './driver.mjs'
import {record} from './record.mjs'
import assert from 'node:assert/strict'
const read=async f=>readWorld(JSON.parse(strFromU8(unzipSync(await readFile(f))['world.json'])))
const src=process.argv[2],world=await read(src),scene=compile(world)
const [road]=scene.ground.decks.filter(d=>d.route.use==='road')
const {page,browser,errors,snap}=await start(1600,900)
const btn=name=>page.getByRole('button',{name,exact:true}).first()
const click=name=>btn(name).click({timeout:20000})
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:90000})
const review=async()=>{
  await page.locator('[data-review]').waitFor({timeout:90000})
  await ready()
  assert.ok(await btn('保存工程 Ctrl+S').isDisabled())
}
const pose=async(eye,target)=>{
  if(!await btn('视角').isVisible())await click('环境设置')
  await click('视角');await click('调节机位')
  for(const [name,values] of [['镜头位置 · m',eye],['注视点 · m',target]])for(let i=0;i<3;i++)
    await page.getByLabel(name+'XYZ'[i],{exact:true}).fill(String(values[i]))
  await click('取景预览');await click('收起右栏')
}
const eye=t=>{
  const [x,z]=road.curve.at(t).point
  return [x,scene.ground.roadHeight(road,t)+1.67,z]
}
let stop
const steps=[]
async function photo(name){
  await ready()
  await page.waitForTimeout(450)
  await snap(name)
  steps.push({name,time:Date.now(),revision:await page.locator('.app').getAttribute('data-rev')})
}
try{
  await page.goto(base);await ready()
  await page.locator('[aria-label="打开工程"][type=file]').setInputFiles(src)
  await review();await click('确认写入');await page.locator('[data-review]').waitFor({state:'detached'});await ready()
  await click('自由看');await click('看全貌')
  const origin=eye(.91),aim=eye(.82)
  aim[1]=origin[1]-.5
  await pose(origin,aim)
  await click('环境设置')
  if(!await page.getByLabel('湿度值').isVisible())await click('环境设置')
  await page.getByLabel('湿度值').fill('0')
  await click('预览环境');await review()
  await photo('dry-panel')
  await click('只看地图');await photo('dry')
  await click('对照原版');await ready();await photo('wet')
  await click('返回确认')
  assert.ok(await btn('确认写入').isDisabled())
  await click('返回预览');await ready();await click('放弃预览')
  await page.locator('[data-review]').waitFor({state:'detached'});await ready()
  const [dl]=await Promise.all([page.waitForEvent('download'),click('保存工程 Ctrl+S')])
  const dest=join(reports,'restored.zaojing')
  await dl.saveAs(dest)
  assert.deepEqual(await read(dest),world)
  await ready()
  if(await btn('收起右栏').isVisible())await click('收起右栏')
  const building=scene.objects.filter(o=>o.body.kind==='building')
    .sort((a,b)=>road.curve.nearest([b.position[0],b.position[2]]).t-road.curve.nearest([a.position[0],a.position[2]]).t)[0]
  const [x,y,z]=building.position
  const t=road.curve.nearest([x,z]).t
  const front=eye(t)
  const middle=y+building.body.floorHeight*building.scale[1]*.5
  await pose(front,[x,middle,z]);await photo('facing')
  await pose([2*x-front[0],y+2.6,2*z-front[2]],[x,middle,z]);await photo('behind')
  await pose(origin,aim)
  await click('走进去')
  stop=await record(page,reports,'walking')
  await photo('start');await page.keyboard.down('w')
  await page.waitForTimeout(6800);await photo('middle')
  await page.waitForTimeout(6150);await page.keyboard.up('w');await photo('end')
  const end=stop;stop=undefined;await end()
  assert.deepEqual(errors,[])
  await writeFile(join(reports,'receipt.json'),JSON.stringify({origin,aim,steps,unchanged:true,errors},null,2))
} catch(e){await snap('failure');throw e}
finally{try{if(stop)await stop()}finally{await browser.close()}}
