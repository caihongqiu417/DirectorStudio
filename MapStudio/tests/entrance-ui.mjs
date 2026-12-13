/** Use the saved result of a real AI session. Exercise the same inspector
 * fields a player sees, then compare the downloaded projects and walk through. */
import {start,reports,base} from './driver.mjs'
import {record} from './record.mjs'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {unzipSync,strFromU8} from 'fflate'
import {compile,readWorld,changes,doorPoint,worldXZ,dist,walk} from '../dist/sdk/index.js'
import assert from 'node:assert/strict'
const {browser,page,snap,errors}=await start(1600,900)
const steps=[],details={},video=process.env.RECORD==='1'
let stop
const read=async p=>readWorld(JSON.parse(strFromU8(unzipSync(await readFile(p))['world.json'])))
const btn=name=>page.getByRole('button',{name,exact:true}).first()
const click=async name=>{await btn(name).click({timeout:30000});if(video)await page.waitForTimeout(270)}
const ready=async()=>page.locator('.app[data-ready=true]').waitFor({timeout:150000})
const preview=async()=>{
  await page.locator('[data-review],.notification.error').first().waitFor({timeout:150000})
  await ready()
  if(await page.locator('.notification.error').isVisible())throw Error(await page.locator('.notification.error').innerText())
  assert.ok(await btn('保存工程 Ctrl+S').isDisabled())
}
const decide=async(yes=true)=>{
  await preview()
  await click(yes?'确认写入':'放弃预览')
  await page.locator('[data-review]').waitFor({state:'detached'})
  await ready()
}
const capture=async name=>{
  await ready()
  await page.waitForTimeout(video?820:200)
  await snap(name)
  steps.push({name,t:Date.now(),revision:await page.locator('.app').getAttribute('data-rev')})
}
const download=async(name,button='保存工程 Ctrl+S',ext='.zaojing')=>{
  const [file]=await Promise.all([page.waitForEvent('download',{timeout:150000}),click(button)])
  const dest=join(reports,name+ext)
  await file.saveAs(dest)
  await ready()
  return dest
}
const select=async name=>{
  if(!await page.locator('.leafTitle').first().isVisible())await click('我的物件')
  await page.locator('.leafTitle').filter({has:page.getByText(name,{exact:true})}).first().click()
  await btn('预览修改').waitFor()
}
const open=async filename=>{
  await page.locator('[aria-label="打开工程"][type=file]').setInputFiles(filename)
  await decide()
}
const moveHouse=async()=>{
  const exact=page.getByText('精确调整位置、方向和大小',{exact:true})
  if(!await page.getByLabel('位置 · mX').isVisible())await exact.click()
  await page.getByLabel('位置 · mX').fill('3')
  await page.getByLabel('旋转 · °Y').fill('-18')
  await click('预览修改')
}
const camera=async(eye,target)=>{
  if(!await btn('视角').isVisible())await click('环境设置')
  await click('视角');await click('调节机位')
  for(const [name,values] of [['镜头位置 · m',eye],['注视点 · m',target]])for(let i=0;i<3;i++)
    await page.getByLabel(name+'XYZ'[i],{exact:true}).fill(String(values[i]))
  await click('取景预览');await click('收起右栏')
}
try{
  const original=await read(process.argv[2])
  const building=original.nodes.find(n=>n.body.kind==='building')
  const road=original.nodes.find(n=>n.body.door?.building===building.id)
  assert.ok(road&&building)
  await page.goto(base);await ready()
  if(video)stop=await record(page,reports,'editing')
  await open(process.argv[2]);await click('从上看');await click('看布局')
  await capture('01-source')
  await select(building.name)
  await moveHouse();await preview()
  assert.ok((await page.getByLabel('实际改动').innerText()).includes(road.name))
  await capture('02-move')
  await click('只看地图');await capture('03-clear')
  await click('对照原版');await capture('04-before')
  await click('返回预览');await ready();await click('返回确认');await decide(false)
  assert.deepEqual(await read(await download('discarded')),original)
  await moveHouse();await decide()
  const next=await read(await download('attached'))
  assert.deepEqual(changes(original,next).modified.sort(),[road.id,building.id].sort())
  const after=next.nodes.find(n=>n.id===road.id)
  const house=next.nodes.find(n=>n.id===building.id)
  assert.deepEqual(house.position,[3,0,0])
  assert.equal(house.rotation[1],-18)
  details.doorError=dist(worldXZ(after,after.body.points.at(-1)),doorPoint(house,'front'))
  assert.ok(details.doorError<1e-6)
  assert.deepEqual(after.body.points[0],road.body.points[0])
  await capture('05-adopted')
  await select(road.name)
  const door=page.getByLabel('终点接到',{exact:true})
  assert.equal(await door.inputValue(),building.id+'|front')
  await door.selectOption('')
  await click('预览修改');await preview();await capture('06-release');await decide()
  const detached=await read(await download('detached'))
  assert.deepEqual(changes(next,detached).modified,[road.id])
  assert.equal(detached.nodes.find(n=>n.id===road.id).body.door,undefined)
  await door.selectOption(building.id+'|front')
  await click('预览修改');await decide()
  assert.deepEqual(await read(await download('reattached')),next)
  await click('锁定');await decide()
  await select(building.name)
  await page.getByText('精确调整位置、方向和大小',{exact:true}).click()
  await page.getByLabel('位置 · mX').fill('4')
  await click('预览修改')
  await page.locator('.notification.error').waitFor()
  details.lock=await page.locator('.notification.error').innerText()
  assert.match(details.lock,/锁定/)
  await capture('07-lock')
  await click('关闭提示')
  await click('新建工程');await decide()
  await open(join(reports,'attached.zaojing'))
  assert.deepEqual(await read(await download('reopened')),next)
  await capture('08-reopened')
  await click('自由看');await click('看全貌')
  const front=worldXZ(house,[0,15]),back=worldXZ(house,[0,-15])
  await camera([front[0],2.2,front[1]],[3,1.5,0]);await capture('09-front')
  await camera([back[0],2.2,back[1]],[3,1.5,0]);await capture('10-back')
  if(stop){const end=stop;stop=undefined;await end()}
  const site=compile(next)
  const through=(start,end)=>{
    let feet=[start[0],site.ground.floor(start),start[1]],maxError=0
    const count=Math.ceil(dist(start,end)/.1),dx=(end[0]-start[0])/count,dz=(end[1]-start[1])/count
    for(let i=1;i<=count;i++){
      feet=walk(site,feet,dx,dz)
      maxError=Math.max(maxError,dist([feet[0],feet[2]],[start[0]+dx*i,start[1]+dz*i]))
    }
    return {count,maxError}
  }
  details.front=through(front,back)
  details.back=through(back,front)
  assert.ok(details.front.maxError<.01&&details.back.maxError<.01)
  if(video){
    await camera([front[0],1.67,front[1]],[3,1.67,0]);await click('走进去')
    stop=await record(page,reports,'walk')
    await page.keyboard.down('w')
    await page.waitForTimeout(12600)
    await page.keyboard.up('w')
    await capture('11-after')
    const end=stop;stop=undefined;await end()
  }
  assert.deepEqual(errors,[])
  console.log('ENTRANCE_UI_OK',details)
}catch(e){
  details.error=String(e)
  await snap('failure').catch(()=>{})
  throw e
}finally{
  await writeFile(join(reports,'checks.json'),JSON.stringify({details,steps,errors},null,2))
  try{if(stop)await stop()}finally{await browser.close()}
}
