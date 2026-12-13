/** Real user controls only. The SDK reads actual downloads for verification.
 * Start with hall-live-v2/port/reopened.zaojing in a new output folder. */
import {readFile,writeFile,access} from 'node:fs/promises'
import {join} from 'node:path'
import {start,reports,base} from './driver.mjs'
import {record} from './record.mjs'
import {strFromU8,unzipSync} from 'fflate'
import {readWorld,compile,readExchange,worldXZ} from '../dist/sdk/index.js'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

const src=process.argv[2],video=process.env.RECORD==='1'
const json=data=>JSON.parse(strFromU8(data))
const read=async file=>readWorld(json(unzipSync(await readFile(file))['world.json']))
const before=await read(src),site=compile(before)
const [road]=site.ground.decks.filter(r=>r.route.use==='road')
assert.ok(road&&!('gradeLimit' in road.route))
const id=road.node.id,L=road.curve.length
const expected=structuredClone(before)
expected.nodes.find(n=>n.id===id).body.gradeLimit=.18
const N=Math.ceil(L/.125)
const heights=(s,r,t)=>[-r.width/2,0,r.width/2].map(u=>s.ground.roadHeight(r,t,u))
const cross=Array.from({length:N+1},(_,i)=>{
  const [l,c,r]=heights(site,road,i/N)
  return {station:i*L/N,percent:100*Math.abs(l-r)/road.width}
}).sort((a,b)=>b.percent-a.percent)[0]
const m=Math.max(10,Math.min(L-10,cross.station))
const pt=(s,dy,side=0)=>{
  const [x,z]=road.curve.at(s/L,side).point
  return [x,site.ground.roadHeight(road,s/L,side)+dy,z]
}
const look=(a,b,fov)=>[a,[b[0],Math.min(b[1],a[1]-.055*Math.hypot(a[0]-b[0],a[2]-b[2])),b[2]],fov]
const buildings=site.objects.filter(n=>n.body.kind==='building')
const views={
  north:look(pt(m-8,1.05),pt(m,.5),60),
  south:look(pt(m+8,1.58),pt(m,.23),62),
  loading:look(pt(m-9,4.1,-4),buildings[0].position,62),
  curb:look(pt(m+5,1.23,1.56),pt(m,.29,-.6),64)
}
const trace={src,id,road:road.node.name,beforeCross:cross,views,steps:[],walks:[],exchange:[]}
const {browser,page,errors,snap}=await start(1600,900)
let stop
const btn=name=>page.getByRole('button',{name,exact:true}).first()
const click=async name=>{await btn(name).click({timeout:20000});if(video)await page.waitForTimeout(165)}
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:120000})
const step=async name=>{
  trace.steps.push({name,time:Date.now(),revision:await page.locator('.app').getAttribute('data-rev')})
  console.log('GRADE',name)
}
const shot=async name=>{await ready();await page.waitForTimeout(video?560:310);await snap(name);await step(name)}
const preview=async()=>{
  await page.locator('[data-review],.notification.error').first().waitFor({timeout:120000})
  await ready()
  if(await page.locator('.notification.error').isVisible())throw Error(await page.locator('.notification.error').innerText())
  assert.ok(await btn('保存工程 Ctrl+S').isDisabled())
  return (await page.locator('[data-review]').first().innerText()).replaceAll('\n',' ')
}
const decide=async yes=>{
  await step((yes?'确认 ':'放弃 ')+await preview())
  await click(yes?'确认写入':'放弃预览')
  await page.locator('[data-review]').waitFor({state:'detached'})
  await ready()
}
const down=async(name,button='保存工程 Ctrl+S')=>{
  const dest=join(reports,name)
  assert.ok(!await access(dest).then(()=>true,()=>false),'请选择新的测试目录。')
  const [dl]=await Promise.all([page.waitForEvent('download',{timeout:180000}),click(button)])
  await dl.saveAs(dest);await ready();return dest
}
const save=async(name,ref)=>{
  const actual=await read(await down(name+'.zaojing'))
  assert.deepEqual(actual,ref)
  await step('核对 '+name);return actual
}
const open=async path=>{
  await page.locator('[aria-label="打开工程"][type=file]').setInputFiles(path)
  await decide(true);await click('自由看');await click('看全貌')
}
const select=async()=>{
  if(!await btn('预览修改').isVisible()){
    if(!await page.locator('.leafTitle').first().isVisible())await click('我的物件')
    await page.locator('.leafTitle').filter({has:page.getByText(road.node.name,{exact:true})}).first().click()
  }
  await btn('预览修改').waitFor()
}
const check=page.getByLabel('整平路面',{exact:true})
const limit=page.getByLabel('最大坡度值',{exact:true})
const set=async on=>{
  await select();assert.equal(await check.isChecked(),!on)
  await check.setChecked(on)
  if(on)assert.equal(await limit.inputValue(),'18')
  else assert.ok(!await limit.isVisible())
  await click('预览修改')
  const facts=await preview()
  if(on){trace.facts=facts;assert.match(facts,/18%/)}
}
const pose=async([a,b,fov])=>{
  if(!await btn('视角').isVisible())await click('环境设置')
  await click('视角');await click('调节机位')
  for(const [key,values] of [['镜头位置 · m',a],['注视点 · m',b]])for(let i=0;i<3;i++)
    await page.getByLabel(key+'XYZ'[i],{exact:true}).fill(String(values[i]))
  await page.getByLabel('视场角值',{exact:true}).fill(String(fov))
  await click('取景预览');await click('收起右栏')
}
const photos=async stage=>{
  for(const [name,v] of Object.entries(views)){
    await pose(v);await shot(stage+'-'+name)
    await click('导出');await down(stage+'-'+name+'.png','视口图片')
  }
}
const measure=async(stage,world)=>{
  await select()
  await click('试走');await click('取所选道路端点')
  await btn('下载测量 JSON').waitFor({timeout:90000})
  await shot(stage+'-walk')
  const walk=JSON.parse(await readFile(await down(stage+'-walk.json','下载测量 JSON')))
  assert.equal(walk.rules.mode,'paths')
  for(const leg of [walk.forward,walk.reverse]){
    assert.deepEqual(leg.roads,[id])
    assert.ok(leg.walk.maxError<.05)
  }
  trace.walks.push({stage,from:walk.from,to:walk.to,length:walk.forward.length,points:walk.forward.points.length,
    forward:walk.forward.walk.maxError,reverse:walk.reverse.walk.maxError})
  await click('导出')
  const pack=unzipSync(await readFile(await down(stage+'-exchange.zip','跨引擎场景包')))
  const manifest=readExchange(json(pack['manifest.json']))
  assert.deepEqual(readWorld(json(pack['world.json'])),world)
  const digest=x=>createHash('sha256').update(x).digest('hex')
  assert.equal(digest(pack['world.json']),manifest.worldSHA256)
  assert.equal(digest(pack['navigation.json']),manifest.navigationSHA256)
  assert.deepEqual(json(pack['navigation.json']),walk.data)
  for(const mesh of manifest.meshes)assert.equal(digest(pack['Models/'+mesh.hash+'.glb']),mesh.hash)
  trace.exchange.push({stage,id:manifest.id,hash:manifest.worldSHA256,nodes:manifest.nodes.length,meshes:manifest.meshes.length})
  await click('收起右栏')
}
const finish=async()=>{if(stop){const f=stop;stop=undefined;await f()}}
const drive=async stage=>{
  await pose(views.north)
  await click('走进去');await page.keyboard.press('Tab')
  await page.waitForTimeout(300)
  stop=await record(page,reports,stage+'-walk')
  await shot(stage+'-start')
  const advance=async()=>{await page.keyboard.down('w');await page.waitForTimeout(7200);await page.keyboard.up('w')}
  await advance()
  await page.mouse.move(1310,438);await page.mouse.down()
  for(let i=1;i<=72;i++){await page.mouse.move(1310-i*849/72,438);await page.waitForTimeout(23)}
  await page.mouse.up();await shot(stage+'-return')
  await advance();await shot(stage+'-end');await finish()
  await page.keyboard.press('Tab');await page.keyboard.press('Escape')
}
try{
  await page.goto(base);await ready()
  if(video)stop=await record(page,reports,'editing')
  await open(src);await save('original',before)
  await photos('before');await measure('before',before)
  await pose(views.north)
  await set(true);await shot('01-preview');await click('只看地图');await shot('02-preview-clean')
  await click('对照原版');await shot('03-compare');await click('返回确认')
  assert.ok(await btn('确认写入').isDisabled())
  await click('返回预览');await ready();await decide(false)
  await save('discarded',before)
  await set(true);await decide(true);await save('graded',expected)
  await click('撤销 Ctrl+Z');await preview();await shot('04-undo');await decide(true);await save('undo',before)
  await click('重做 Ctrl+Y');await preview();await shot('05-redo');await decide(true);await save('redo',expected)
  await set(false);await shot('06-disable');await decide(true);await save('disabled',before)
  await set(true);await decide(true);await save('committed',expected)
  await click('新建工程');await decide(true);await open(join(reports,'committed.zaojing'))
  const edited=await save('reopened',expected)
  const graded=compile(edited)
  trace.buildings=buildings.map(b=>{
    const next=graded.byId.get(b.id)
    return {id:b.id,from:b.position,to:next.position,drift:Math.hypot(...b.position.map((v,i)=>v-next.position[i]))}
  })
  await photos('after')
  await select();assert.ok(await check.isChecked());assert.equal(await limit.inputValue(),'18')
  await shot('07-reopened');await measure('after',edited)
  await finish()
  if(video){
    await drive('after')
    await open(src);await drive('before')
  }
  assert.ok(trace.buildings.every(n=>n.drift<1e-5))
  assert.deepEqual(errors,[])
  console.log('GRADE_UI_OK')
}catch(error){
  trace.failure=String(error)
  await snap('failure').catch(()=>{})
  console.log((await page.locator('body').innerText()).slice(-400))
  throw error
}finally{
  await writeFile(join(reports,'trace.json'),JSON.stringify({...trace,errors},null,2))
  try{await finish()}finally{await browser.close()}
}
