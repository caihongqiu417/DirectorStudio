/** A saved player map, then a second editing session through visible controls.
 * This is authored content for one playtest. SDK access is read-only. */
import {start,base,reports} from './driver.mjs'
import {record} from './record.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {dimensions} from './dock-fit.mjs'
import {verify} from './dock-audit.mjs'
import {unzipSync,strFromU8} from 'fflate'
import {compile,readWorld,worldXZ} from '../dist/sdk/index.js'
import {library} from '../dist/sdk/library.js'
import assert from 'node:assert/strict'

const src=process.argv[2],frame=process.argv[3],video=process.env.RECORD==='1'
assert.ok(['beam','portal'].includes(frame))
const read=async file=>readWorld(JSON.parse(strFromU8(unzipSync(await readFile(file))['world.json'])))
const original=await read(src),before=compile(original)
const houses=before.objects.filter(n=>n.body.kind==='building'&&n.anchor).sort((a,b)=>b.anchor.t-a.anchor.t)
const [source,control]=houses
const road=original.nodes.find(n=>n.id===source.anchor.path)
assert.ok(source.body.entry==='through'&&control&&road)
const steps=[],results={src,frame,steps,poses:{},assets:[],placements:[]}
const {page,browser,errors,snap}=await start(1600,900)
page.setDefaultTimeout(11000)
let stop
const btn=name=>page.getByRole('button',{name,exact:true}).first()
const click=async name=>{await btn(name).click({timeout:25000});if(video)await page.waitForTimeout(170)}
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:120000})
const review=async()=>{
  await page.locator('[data-review],.notification.error').first().waitFor({timeout:120000})
  await ready()
  if(await page.locator('.notification.error').isVisible())throw Error(await page.locator('.notification.error').innerText())
  assert.ok(await btn('保存工程 Ctrl+S').isDisabled())
}
const step=async name=>{
  steps.push({name,time:Date.now(),revision:await page.locator('.app').getAttribute('data-rev')})
  console.log('DOCK',name)
}
const decide=async(yes=true)=>{
  await review()
  await step((yes?'确认 ':'放弃 ')+(await page.locator('[data-review]').first().innerText()).replaceAll('\n',' ').slice(0,160))
  await click(yes?'确认写入':'放弃预览')
  await page.locator('[data-review]').waitFor({state:'detached'})
  await ready()
}
const field=name=>page.locator('.inspector .field').filter({has:page.getByText(name,{exact:true})}).first()
const value=(name,v)=>field(name).locator('input').first().fill(String(v))
const choice=(name,v)=>field(name).locator('select').selectOption(v)
const fill=(name,v)=>page.getByLabel(name,{exact:true}).fill(String(v))
const camera=async(eye,target,fov=47)=>{
  if(!await btn('视角').isVisible())await click('环境设置')
  await click('视角');await click('调节机位')
  for(const [name,values] of [['镜头位置 · m',eye],['注视点 · m',target]])for(let i=0;i<3;i++)await fill(name+'XYZ'[i],values[i])
  await fill('视场角值',fov)
  await click('取景预览');await click('收起右栏')
}
const select=async name=>{
  if(!await page.locator('.leafTitle').first().isVisible())await click('我的物件')
  await page.locator('.leafTitle').filter({has:page.getByText(name,{exact:true})}).first().click()
  await btn('预览修改').waitFor()
}
const down=async(name,label='保存工程 Ctrl+S')=>{
  const [dl]=await Promise.all([page.waitForEvent('download',{timeout:90000}),click(label)])
  const p=join(reports,name)
  await dl.saveAs(p);await ready();return p
}
const open=async src=>{await page.locator('[aria-label="打开工程"][type=file]').setInputFiles(src);await decide()}
const photo=async(name,clean=false)=>{
  await ready();await page.waitForTimeout(video?740:350);await snap(name);await step(name)
  if(clean){await click('导出');await down(name+'.png','视口图片')}
}
const xyz=(b,u,y,v)=>{
  const [x,z]=worldXZ(b,[u,v])
  return [x,b.position[1]+y*b.scale[1],z]
}
const look=(name,eye,aim,fov)=>results.poses[name]=[xyz(source,...eye),xyz(source,...aim),fov]
look('front',[7,3.6,17],[0,2.05,1.1],45)
look('rear',[-7,3.2,-16],[0,2.1,-1.9],46)
look('receiving',[-7.4,1.96,9.8],[-3.25,1.16,4.3],41)
look('service',[7.65,2.04,-9.55],[3.55,1.18,-4.75],44)
look('inside',[-1.18,1.86,2.45],[-4.95,1.05,-.12],49)
const setHouse=async()=>{
  await choice('构造',frame)
  for(const [key,v] of [['宽度',12],['进深',7],['门廊进深',2],['层高',4.8]])await value(key,v)
  for(const [key,v] of [['立面','brick'],['梁柱','metal'],['屋瓦','metal']])await choice(key,v)
  await fill('窗光值',.38)
  await click('预览修改');await review()
}
const stopVideo=async()=>{if(stop){const f=stop;stop=undefined;await f()}}
async function run(){
  await page.goto(base);await ready()
  if(video)stop=await record(page,reports,'editing')
  await open(src);await click('自由看');await click('看全貌')
  assert.ok(!original.terrain.gradeEntries,'请用未整平门阶的原始存档做对照。')
  await camera(...results.poses.rear);await photo('legacy-rear',true)
  await click('环境设置')
  await page.getByText('更多地形参数',{exact:true}).click()
  await page.getByLabel('整平门前台阶',{exact:true}).check()
  await click('预览环境');await review();await photo('grade-preview');await decide()
  const graded=await read(await down('graded.zaojing'))
  assert.deepEqual(graded,{...original,terrain:{...original.terrain,gradeEntries:true}})
  for(const name of ['rear','front']){
    await camera(...results.poses[name]);await photo('before-'+name,true)
  }
  await select(source.name)
  await setHouse();await photo('preview');await click('只看地图');await photo('trial')
  await click('对照原版');await photo('original')
  await click('返回预览');await ready();await click('返回确认');await decide(false)
  assert.deepEqual(await read(await down('discarded.zaojing')),graded)
  await setHouse();await decide()
  const structure=await read(await down('structure.zaojing'))
  const site=compile(structure),house=site.objects.find(n=>n.id===source.id)
  assert.equal(house.body.frame,frame)
  assert.deepEqual(house.anchor,source.anchor)
  for(const name of ['front','rear']){
    await camera(...results.poses[name]);await photo('empty-'+name,true)
  }
  await dress(site,house)
}
async function dress(site,house){
  await click('环境设置')
  await value('名称','潮线以西 · 晚班交接')
  await fill('场景故事','雨刚停，末班货车还没到。临路一侧留着封好的货箱，后门堆着回收空筐，检修班刚把备用机拖到架边。')
  for(const [key,v] of [['时间',16.8],['冷暖',-.21],['云量',.38],['湿度',.69]])await fill(key+'值',v)
  await page.getByText('更多光照设置',{exact:true}).click()
  await fill('太阳方向值',318)
  await click('预览环境');await review();await photo('sun-trial');await decide()
  const deck=.35,top=.78/house.scale[1]
  const objects=[
    ['crate','等车的封箱',-4.21,4.49,6,'装车口内侧留人行余量。'],
    ['wood','封样木桶',-5.84,4.32,-7,'等清点的样品，桶箍朝外。'],
    ['boxes','随货周转箱',-5.54,5.29,-13,'车到后最后上车，靠装卸台边。'],
    ['hydrant','卸货台水栓',4.73,4.79,3,'门口的另一侧留空，方便取用。'],
    ['rack','退件架',5.04,-4.21,180,'沿后墙放置，空筐先回收再上架。'],
    ['generator','待检备用机',3.72,-4.70,167,'备用机刚被拖离工作间，等待检修。'],
    ['boxes','待洗空筐',5.36,-5.12,-172,'从后门送回的空筐，留在货架脚边。'],
    ['desk','收发台',-5.07,.12,90,'沿侧墙放，登记时看得见装车口。'],
    ['stool','交班的凳子',-3.98,.33,78,'上一班起身时拉开了半步。'],
    ['lanternOil','值夜油灯',-5.19,-.54,82,'靠近桌角，留出中间记账。',top],
    ['light','灯芯',-5.19,-.54,0,'按玻璃罩里的火焰中心定位，离台面约二十六厘米。',top+.2605/house.scale[1]],
  ]
  for(const [asset,name,u,v,yaw,note,lift=0] of objects.slice(0,Number(process.env.COUNT||objects.length))){
    const item=library.find(i=>i.id===asset)
    if(item&&!results.assets.some(a=>a.id===asset))results.assets.push(await dimensions(asset))
    const spot=xyz(house,u,deck+lift,v),side=Math.sign(v),inside=Math.abs(v)<house.body.depth/2
    const eye=inside?xyz(house,u+1.94,2.9,v+.55):xyz(house,u+Math.sign(u)*.86,2.86,v+side*3.2)
    await camera(eye,spot,53)
    if(item){
      await click('素材库')
      await page.getByPlaceholder('找素材、标签、作者').fill(item.name)
      await page.locator('.gallery button').filter({hasText:item.name}).first().click()
      if(await btn('收起左栏').isVisible())await click('收起左栏')
    }else{assert.equal(asset,'light');await click('创建');await click('添加点光源')}
    const rect=await page.locator('main>canvas').boundingBox()
    await page.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2)
    await review();await photo('place-'+asset+results.placements.length);await decide()
    await value('名称',name)
    if(!await page.getByLabel('物件备注').isVisible())await page.getByText('分组和备注',{exact:true}).click()
    await value('分组',inside?'交接班':side>0?'临路收发':'返库检修')
    await fill('物件备注',note)
    if(asset==='boxes')await value('色调','#ede4b4')
    if(!item){
      await value('光强',2.1);await value('作用距离',3.2);await value('颜色','#ff9e48')
    }
    if(!await page.getByLabel('位置 · mX').isVisible())await page.getByText('精确调整位置、方向和大小',{exact:true}).click()
    const [x,y,z]=spot
    const expected=[x,y-site.ground.height([x,z]),z]
    for(let i=0;i<3;i++)await fill('位置 · m'+'XYZ'[i],expected[i])
    await fill('旋转 · °Y',house.rotation[1]+yaw)
    // The mesh flame is ~6 mm in radius. Scale the built-in luminaire,
    // leaving the independently authored light intensity and reach intact.
    if(!item)for(const axis of 'XYZ')await fill('缩放'+axis,.069)
    await click('预览修改');await decide()
    results.placements.push({name,asset,spot,yaw:house.rotation[1]+yaw,note,u,v,lift})
  }
  const shots={front:'临路出货',rear:'背海回收',receiving:'等车的货',service:'待检备用机',inside:'收发台交班'}
  for(const [key,title] of Object.entries(shots)){
    await camera(...results.poses[key])
    await click('环境设置');await click('视角')
    await page.getByPlaceholder('机位名称').fill(title)
    await click('保存当前机位');await decide()
  }
  const saved=await down('dressed.zaojing')
  await click('新建工程');await decide()
  await open(saved);await click('自由看');await click('看全貌')
  assert.deepEqual(await read(await down('reopened.zaojing')),await read(saved))
  for(const [name,title] of Object.entries(shots)){
    await click('环境设置');await click('视角')
    await page.locator('button.listItem').filter({hasText:title}).click()
    await click('收起右栏');await photo('after-'+name,true)
  }
  const active=await read(saved)
  for(const [key,title] of Object.entries(shots)){
    const view=active.cameras.find(c=>c.name===title).view
    const [eye,target,fov]=results.poses[key]
    assert.ok(view.eye.every((x,i)=>Math.abs(x-eye[i])<1e-4))
    assert.ok(view.target.every((x,i)=>Math.abs(x-target[i])<1e-4))
    assert.equal(view.fov,fov)
  }
  for(const name of ['等车的封箱','待检备用机','值夜油灯']){
    await select(name)
    assert.equal(await field('名称').locator('input').first().inputValue(),name)
    await photo('selected-'+name)
  }
  const start=site.ground.decks.find(d=>d.node.id===road.id).curve.at(house.anchor.t).point
  const end=worldXZ(house,[0,-11])
  await click('试走')
  const map=await page.getByLabel('通行俯视图').boundingBox()
  for(const [x,z] of [start,end]){
    await page.mouse.click(map.x+map.width*(.5+x/original.terrain.span),map.y+map.height*(.5+z/original.terrain.span))
    await page.waitForTimeout(300)
  }
  await down('passage.json','下载测量 JSON');await photo('passage')
  await select(road.name);await click('试走');await click('取所选道路端点')
  await down('road.json','下载测量 JSON');await photo('road')
  await stopVideo()
  if(frame==='portal')await verify(reports,results)
  if(video){
    await click('新建工程');await decide();await open(saved)
    await click('自由看');await click('看全貌')
    const y=site.ground.floor(start)+1.67
    await camera([start[0],y,start[1]],[end[0],y-.5,end[1]])
    await click('走进去');await page.keyboard.press('Tab');await page.waitForTimeout(450)
    const advance=async ms=>{await page.keyboard.down('w');await page.waitForTimeout(ms);await page.keyboard.up('w')}
    const turn=async(dx,n)=>{
      await page.mouse.move(1300,455);await page.mouse.down()
      for(let i=1;i<=n;i++){await page.mouse.move(1300-dx*i/n,455);await page.waitForTimeout(26)}
      await page.mouse.up()
    }
    stop=await record(page,reports,'walk')
    await photo('walk-enter')
    await advance(9300);await turn(849,84);await photo('walk-return')
    await advance(9300);await turn(424,47);await photo('walk-street')
    await advance(5800);await photo('walk-end')
    await stopVideo()
  }
}
try{
  await run()
  assert.deepEqual(errors,[])
  console.log('DOCK_UI_OK')
}catch(e){
  results.error=String(e)
  await snap('failure').catch(()=>{})
  throw e
}finally{
  await writeFile(join(reports,'receipt.json'),JSON.stringify({...results,errors},null,2))
  try{await stopVideo()}finally{await browser.close()}
}
