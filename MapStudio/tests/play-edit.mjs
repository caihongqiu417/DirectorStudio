/** UI only. No calls into Workspace or renderer, no generated plans. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { strFromU8, unzipSync } from 'fflate'
import { start, base } from './driver.mjs'
import { edits } from './play-edit-cases.mjs'

const root=process.env.NAV_REPORTS||join(tmpdir(),'Zaojing-dev','reports','navigation')
const out=process.env.EDIT_REPORTS||join(root,'..','play-edit')
const requested=new Set(process.argv.slice(2))
const scenarios=edits.filter(row=>!requested.size||requested.has(row.id))
if(!scenarios.length||requested.size&&scenarios.length!==requested.size)throw Error('Unknown scenario')
const json=data=>JSON.stringify(data,null,2)+'\n'
const hash=data=>createHash('sha256').update(data).digest('hex')
const world=async path=>JSON.parse(strFromU8(unzipSync(await readFile(path))['world.json']))
const records=[]
await mkdir(out,{recursive:true})
const {browser,page,errors}=await start(1366,840)
page.setDefaultTimeout(16000)
let dir,state,stage,requests=[]
await page.route('**/api/**',r=>{
  const url=new URL(r.request().url())
  if(url.pathname==='/api/status'&&r.request().method()==='GET')return r.continue()
  requests.push(url.pathname)
  return r.abort()
})
const btn=name=>page.getByRole('button',{name,exact:true})
const click=name=>btn(name).click()
const main=page.locator('main>canvas')
const panel=page.locator('aside.inspector')
const input=name=>panel.locator('label.field').filter({has:page.getByText(name,{exact:true})})
const rev=async()=>Number(await page.locator('.app').getAttribute('data-rev'))
const review=page.locator('[data-review]')
const ready=()=>page.locator('.app[data-ready="true"]').waitFor({timeout:60000})
async function shot(tag){
  stage=tag
  await page.screenshot({path:join(dir,tag+'.jpg'),quality:90,animations:'disabled'})
  state.screens.push(tag+'.jpg')
}
async function inspect(mode='apply',tag){
  const warning=page.locator('.notification.error')
  await review.or(warning).first().waitFor({timeout:45000})
  await ready()
  if(await warning.isVisible())throw Error(await warning.innerText())
  const before=await rev()
  const label=await review.locator('.reviewTitle strong').innerText()
  assert.ok(await btn('保存工程 Ctrl+S').isDisabled())
  if(tag)await shot(tag)
  if(tag&&mode!=='load'){
    await click('对照原版')
    await btn('返回预览').waitFor()
    await ready()
    assert.ok(await btn('确认写入').isDisabled())
    assert.equal(await rev(),before)
    await shot(tag+'-original')
    await click('返回预览')
    await btn('对照原版').waitFor()
    await ready()
  }
  await click(mode==='drop'?'放弃预览':'确认写入')
  await review.waitFor({state:'detached'})
  await ready()
  const after=await rev()
  assert.equal(after,mode==='load'?0:before+(mode==='apply'?1:0))
  state.reviews.push({label,mode,before,after})
}
async function load(path,tag){
  stage='open'
  await page.locator('input[aria-label="打开工程"]').setInputFiles(path)
  await inspect('load',tag)
  assert.equal(await btn('下载测量 JSON').count(),0)
}
async function download(button,name){
  const [file]=await Promise.all([page.waitForEvent('download'),click(button)])
  const path=join(dir,name)
  await file.saveAs(path)
  await ready()
  return path
}
async function save(name){
  return world(await download('保存工程 Ctrl+S',name+'.zaojing'))
}
async function close(){
  for(const name of ['收起右栏','收起左栏'])if(await btn(name).isVisible())await click(name)
}
async function map(span){
  await close()
  await click('从上看')
  const box=await main.boundingBox()
  const k=Math.min(box.width,box.height)/(span*1.06)
  return ([x,z])=>[box.x+box.width/2+x*k,box.y+box.height/2+z*k]
}
async function draw(points){
  await page.mouse.move(...points[0])
  await page.mouse.down()
  for(const p of points.slice(1))await page.mouse.move(...p,{steps:8})
  await page.mouse.up()
}
async function choose(name){
  await click('我的物件')
  await page.locator('.leafTitle').filter({hasText:name}).click()
  await panel.getByText('外观和大小',{exact:true}).waitFor()
}
async function measure(label){
  await click('试走')
  await click('取所选道路端点')
  await btn('下载测量 JSON').or(panel.getByRole('alert')).first().waitFor({timeout:60000})
  if(await panel.getByRole('alert').isVisible())throw Error(await panel.getByRole('alert').innerText())
  await btn('下载测量 JSON').scrollIntoViewIfNeeded()
  await shot(label)
  const data=JSON.parse(await readFile(await download('下载测量 JSON',label+'.json'),'utf8'))
  assert.equal(data.state,'已确认')
  assert.equal(data.data.worldId,state.world)
  assert.equal(data.revision,await rev())
  assert.equal(data.rules.mode,'paths')
  return data
}
async function run(c){
  dir=join(out,c.id)
  await mkdir(dir,{recursive:true})
  state={...c,screens:[],reviews:[]}
  stage='start'
  const file=join(root,c.id,c.id+'.zaojing'),initial=await world(file)
  state.world=initial.id
  state.sourceSHA256=hash(await readFile(file))
  const span=initial.terrain.span
  await page.goto(base)
  await ready()
  assert.ok(await btn('画条路').isVisible(),'Expected empty, isolated browser project')
  await shot('00-empty')
  await load(file,'01-import')
  const convert=await map(span)
  const prompt=page.getByLabel('场景指令')
  state.promptField=await prompt.isVisible()
  if(state.promptField)await prompt.fill(c.goal)
  await click('画线 P')
  await draw(c.points.map(convert))
  await btn('铺设道路').waitFor()
  await shot('02-line')
  await click('铺设道路')
  await inspect('apply','03-road')
  stage='tune road'
  await input('名称').locator('input').fill(c.road)
  await input('用途').locator('select').selectOption(c.use)
  await input('宽度').locator('input').fill(String(c.width))
  await click('预览修改')
  await inspect()
  const roadName=c.road
  const route=await measure('04-clear')
  state.clear={length:route.forward?.length,reverse:route.reverse?.length,error:route.forward?.walk.maxError,
    radius:route.rules.radius,reason:route.examples?.[0]?.reason}
  await close()
  await click('自由看')
  await click('聚焦 F')
  stage='3D loop'
  await click('圈选 L')
  const b=await main.boundingBox()
  await draw([[.42,.54],[.52,.51],[.55,.56],[.46,.6],[.42,.54]].map(([x,y])=>[b.x+b.width*x,b.y+b.height*y]))
  await btn('抬升地形').waitFor()
  await shot('05-loop')
  await click('抬升地形')
  await inspect('drop','06-rejected')
  await click('清除笔迹')
  const first=await save('route')
  const added=first.nodes.filter(n=>!initial.nodes.some(o=>o.id===n.id))
  assert.equal(added.length,1)
  const road=added[0]
  assert.equal(road.name,roadName)
  assert.equal(road.body.width,c.width)
  assert.equal(road.body.use,c.use)
  state.drawn=road.body.points
  assert.equal(route.data.markers[0].path,road.id)
  const center=road.body.points[Math.floor(road.body.points.length/2)]
  stage='post'
  const project=await map(span)
  await click('创建')
  await click('添加立柱')
  await page.mouse.click(...project(center))
  await inspect()
  await input('名称').locator('input').fill(c.post)
  await input('表面').locator('select').selectOption(c.material)
  await input('高度').locator('input').fill('2.4')
  await panel.getByText('精确调整位置、方向和大小',{exact:true}).click()
  for(const [axis,v] of [['X',center[0]],['Z',center[1]]])await panel.getByLabel('位置 · m'+axis).fill(String(v))
  await click('预览修改')
  await inspect()
  await choose(roadName)
  const blocked=await measure('07-blocked')
  state.blocked={length:blocked.forward?.length,reason:blocked.examples?.[0]?.reason,
    blockers:[...new Set(blocked.examples?.map(x=>x.blocker))]}
  const obstructed=await save('blocked')
  state.originalLift=obstructed.nodes.find(n=>n.name===c.post).position[1]
  await choose(c.post)
  await panel.getByText('精确调整位置、方向和大小',{exact:true}).click()
  for(const [axis,v] of [['X',c.shoulder[0]],['Z',c.shoulder[1]]])await panel.getByLabel('位置 · m'+axis).fill(String(v))
  state.dropHint=await panel.getByText(/移出路面后将落地/).isVisible()
  await shot('07-drop')
  await click('预览修改')
  await inspect('apply','08-shoulder')
  stage='environment'
  await click('环境设置')
  await click(({7:'清晨',14:'午后',17:'傍晚',21:'夜晚'})[c.hour])
  await input('季节').locator('select').selectOption(c.season)
  await click('自由看')
  await click('聚焦 F')
  await click('预览环境')
  await inspect('apply','09-sky')
  const last=await save('edited')
  assert.equal(last.nodes.length,initial.nodes.length+2)
  assert.equal(last.sky.season,c.season)
  assert.equal(last.sky.hour,c.hour)
  const placed=last.nodes.find(n=>n.name===c.post)
  assert.equal(placed.body.height,2.4)
  assert.equal(placed.body.surface,c.material)
  assert.deepEqual(placed.position,[c.shoulder[0],0,c.shoulder[1]])
  state.placed=placed.position
  state.obstacle=placed.id
  state.detected=state.blocked.blockers.includes(placed.id)
  assert.deepEqual(last.nodes.slice(0,initial.nodes.length),initial.nodes)
  assert.deepEqual(last.terrain,initial.terrain)
  assert.deepEqual(last.cameras,initial.cameras)
  stage='reopen'
  await click('新建工程')
  await inspect('load')
  await load(join(dir,'edited.zaojing'))
  const reopened=await save('reopened')
  assert.deepEqual(reopened,last)
  state.reopened=true
  await choose(roadName)
  await click('从上看')
  const final=await measure('10-reopened')
  assert.equal(final.data.markers[0].path,road.id)
  state.final={length:final.forward?.length,reverse:final.reverse?.length,minWidth:final.forward?.minWidth,
    error:final.forward?.walk.maxError,returnError:final.reverse?.walk.maxError,radius:final.rules.radius,reason:final.examples?.[0]?.reason}
  state.walkable=!!final.forward&&!!final.reverse&&final.forward.walk.maxError<=final.rules.radius&&final.reverse.walk.maxError<=final.rules.radius
  assert.ok(state.walkable&&state.detected&&state.dropHint)
  assert.ok(route.forward&&route.reverse&&!blocked.forward&&!blocked.reverse)
  assert.ok(Math.abs(route.forward.length-final.forward.length)<1e-5)
  await close()
  await click('自由看')
  await click('聚焦 F')
  await click('走进去')
  await page.keyboard.down('w')
  await page.waitForTimeout(500)
  await page.keyboard.up('w')
  await shot('11-walk')
  await page.keyboard.press('Escape')
  await click('新建工程')
  await inspect('load')
  assert.deepEqual(requests,[])
  assert.deepEqual(errors,[])
  state.ok=true
}
try{
  for(const c of scenarios){
    const startTime=Date.now()
    console.log('Testing',c.id)
    try{
      await run(c)
    }catch(error){
      state.failure={stage,error:error.message,ui:(await page.locator('body').innerText()).slice(-1400)}
      console.error(state.failure)
      await shot('failure').catch(()=>{})
      process.exitCode=1
    }
    state.elapsedSeconds=(Date.now()-startTime)/1000
    state.errors=errors.slice()
    state.modelRequests=requests.slice()
    await writeFile(join(dir,'result.json'),json(state))
    records.push(state)
    await writeFile(join(out,requested.size?'subset.json':'report.json'),json(records))
    console.log('Result',c.id,state.ok,state.detected,state.walkable,state.elapsedSeconds)
    if(!state.ok)break
  }
}finally{await browser.close()}
