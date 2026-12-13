import {start,base,reports} from './driver.mjs'
import {record} from './record.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {unzipSync,strFromU8} from 'fflate'
import {compile} from '../dist/sdk/index.js'

// Only operate visible UI and file selectors. This original sketch and the
// choreography below are test inputs, independent of the player application.
const {browser,page,snap,errors}=await start(1920,1080)
const slow=process.env.RECORD==='1'
const btn=(name)=>page.getByRole('button',{name,exact:true}).first()
const wait=ms=>page.waitForTimeout(ms)
const click=async name=>{await btn(name).click({timeout:15000});if(slow)await wait(230)}
const canvas=page.locator('main>canvas')
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:180000})
const phases=[]
const shot=async name=>{
  await ready();await wait(slow?850:330)
  await snap(name)
  const rev=await page.locator('.app').getAttribute('data-rev')
  phases.push({name,rev,time:Date.now()})
  console.log(name,rev)
  await writeFile(join(reports,'steps.json'),JSON.stringify(phases,null,2))
}
const review=async()=>{
  await page.locator('[data-review],.notification.error').first().waitFor({timeout:240000})
  await ready()
  if(await page.locator('.notification.error').isVisible())throw Error(await page.locator('.notification.error').innerText())
  assert.equal(await btn('保存工程 Ctrl+S').isDisabled(),true)
}
const decide=async (yes=true)=>{
  await review()
  if(slow)await wait(440)
  await click(yes?'确认写入':'放弃预览')
  await ready()
  await page.locator('[data-review]').waitFor({state:'detached'})
}
const download=async(label,file)=>{
  const [dl]=await Promise.all([page.waitForEvent('download',{timeout:180000}),click(label)])
  await dl.saveAs(join(reports,file));await ready()
}
const trace=async(target,points)=>{
  const rect=await target.boundingBox()
  const at=([x,y])=>[rect.x+x*rect.width,rect.y+y*rect.height]
  await page.mouse.move(...at(points[0]))
  await page.mouse.down()
  for(const p of points.slice(1))await page.mouse.move(...at(p),{steps:slow?12:5})
  await page.mouse.up()
  await wait(300)
}
const field=name=>page.locator('.inspector .field').filter({has:page.getByText(name,{exact:true})}).first()
const value=async(name,v)=>{await field(name).locator('input').first().fill(String(v))}
const choice=async(name,v)=>{await field(name).locator('select').selectOption(v)}
const camera=async(eye,look)=>{
  await click('环境设置')
  if(!await btn('视角').isVisible())await click('环境设置')
  await click('视角')
  await click('调节机位')
  for(const [key,vector] of [['镜头位置 · m',eye],['注视点 · m',look]])
    for(let i=0;i<3;i++)await page.getByLabel(key+'XYZ'[i],{exact:true}).fill(String(vector[i]))
  await click('取景预览')
}
const picture=async(name)=>{
  await click('导出')
  await download('视口图片',name+'.png')
}
let stop
const street=[[.52,.91],[.51,.76],[.49,.67],[.49,.57],[.5,.50]]
const forest=[[.19,.22],[.63,.16],[.77,.25],[.74,.68],[.63,.75],[.59,.53],[.59,.39],[.42,.37],[.39,.60],[.37,.72],[.25,.77],[.19,.55],[.19,.22]]
const draw=async()=>{
  const url=await page.evaluate(({forest,street})=>{
    const tile=document.createElement('canvas');tile.width=tile.height=900
    const g=tile.getContext('2d');g.scale(900,900)
    g.fillStyle='#f4efdf';g.fillRect(0,0,1,1)
    const path=pts=>{g.beginPath();pts.forEach(([u,v])=>g.lineTo(u,v))}
    path(forest);g.fillStyle='#9bb994';g.fill()
    g.strokeStyle='#759273';g.lineWidth=.002;g.stroke()
    g.strokeStyle='#8c95894d';g.lineWidth=.001
    for(let i=1;i<10;i++){const q=i/10;path([[0,q],[1,q]]);g.stroke();path([[q,0],[q,1]]);g.stroke()}
    path(street);g.lineWidth=.04;g.strokeStyle='#b59970';g.stroke()
    g.fillStyle='#aa4d2c';g.fillRect(.455,.425,.09,.075)
    g.font='.024px Microsoft YaHei';g.fillStyle='#fff';g.fillText('驿站',.476,.47)
    g.fillStyle='#2d4a3d';g.fillText('林地',.26,.38);g.fillText('林地',.64,.34)
    g.fillText('山道',.54,.81);g.fillText('北 ↑',.86,.10)
    return tile.toDataURL().split(',')[1]
  },{forest,street})
  const file=join(reports,'林间草图.png')
  await writeFile(file,Buffer.from(url,'base64'))
  return file
}
try{
  const file=await draw()
  const status=await (await page.request.get(base+'/api/status')).json()
  if(!process.env.SKIP_AI)assert.ok(status.local&&status.ready)
  await page.goto(base);await ready()
  if(slow)stop=await record(page,reports,'authoring')
  await shot('01-blank')
  await page.locator('input[aria-label="从参考图开始"]').setInputFiles(file)
  await page.locator('.boardForm select').selectOption('plan')
  for(const [i,k] of ['A','B'].entries()){
    await click('标定点 '+k)
    const box=await page.locator('.imageEditor img').boundingBox()
    await page.mouse.click(box.x+box.width*(i?.9:.1),box.y+box.height*.5)
  }
  const metres=page.getByLabel('两点实际距离')
  for(const text of ['0','','-1']){
    await metres.fill(text)
    assert.ok(await btn('预览参考图').isDisabled())
  }
  await metres.fill('76.8')
  assert.ok(await btn('预览参考图').isEnabled())
  await shot('02-scale')
  await click('预览参考图');await decide()
  await click('画线  P')
  await trace(page.locator('.drawable'),street)
  await shot('03-sketch')
  await click('返回三维场景')
  await click('从上看')
  if(process.env.SKIP_AI)await click('铺设道路')
  else {
    const prompt='只沿我画出的线铺一条宽四米的石板路，叫山道。不要添加别的东西。'
    await page.getByLabel('场景指令').fill(prompt)
    await shot('04-command')
    await click('生成预览');await review()
    await click('查看完整规划')
    const log=JSON.parse(await page.locator('dialog pre').innerText())
    await writeFile(join(reports,'ai.json'),JSON.stringify(log,null,2))
    assert.deepEqual(log.instructions.actions.map(a=>a.action),['path'])
    assert.equal(log.instructions.actions[0].use,'road')
    assert.equal(log.instructions.actions[0].width,4)
    assert.equal(log.instructions.actions[0].surface,'paving')
    await click('关闭窗口')
  }
  await review();await shot('05-route')
  await click('对照原版');await ready()
  assert.equal(await btn('确认写入').isDisabled(),true)
  await click('返回预览');await decide()
  await click('环境设置')
  await choice('地貌','valley')
  await value('边长',96);await value('高差',20)
  await page.getByLabel('草量值').fill('0.63')
  await value('名称','山路来信')
  await page.getByLabel('场景故事').fill('驿站借宿的旅人天亮出发了，门口还有没来得及装车的行李。')
  await click('预览环境');await decide()
  await click('创建');await click('添加建筑')
  const box=await canvas.boundingBox()
  await page.mouse.click(box.x+box.width/2,box.y+box.height*(.5-3.5/(96*1.06)))
  await decide()
  await value('名称','风雨驿')
  await choice('首层通行','through')
  await choice('屋面','swept')
  await value('宽度',8.5);await value('层数',2);await value('门廊进深',1)
  await click('预览修改');await decide()
  await click('自由看')
  await click('选择  V')
  await page.keyboard.press('Escape')
  await click('看布局');await shot('06-block');await picture('block')
  await click('看材质');await shot('07-surface');await picture('surface')
  await click('看全貌')
  await click('笔刷  B');await click('选择可见物件')
  await trace(canvas,[[.495,.485],[.51,.47]])
  await shot('08-brush')
  assert.match(await page.locator('.tags').innerText(),/风雨驿/)
  await choice('立面','vermillion')
  await click('预览修改');await decide(false)
  await click('锁定');await decide()
  await click('参考图板')
  await page.locator('.photo').first().click()
  await click('圈选  L')
  await trace(page.locator('.drawable'),forest)
  await shot('09-loop')
  await click('返回三维场景')
  await click('在笔迹上分布资产')
  await page.getByRole('button',{name:'枫树',exact:true}).click()
  await decide()
  await click('我的物件')
  await page.locator('.leafTitle').filter({hasText:'分布'}).first().click()
  await field('混合资产').locator('select').selectOption(['pine','birch','maple'])
  await value('株 / 100㎡',4)
  await click('预览修改');await decide()
  await page.keyboard.press('Escape')
  await shot('10-grove')
  await click('参考图板')
  await page.locator('.photo').first().click()
  await click('圈选  L')
  await trace(page.locator('.drawable'),[[.34,.46],[.43,.53],[.456,.65],[.43,.77],[.32,.72],[.34,.46]])
  await click('返回三维场景')
  await click('在笔迹上分布资产')
  await page.getByRole('button',{name:'蕨类',exact:true}).click()
  await decide()
  await page.keyboard.press('Escape')
  // Lay in a low middle storey and a smaller pool of colour at the verge.
  for(const [asset,shape] of [
    ['阔叶灌丛',[[.57,.465],[.67,.425],[.71,.5],[.655,.585],[.59,.55],[.57,.465]]],
    ['青苔石群',[[.37,.49],[.42,.455],[.445,.485],[.41,.54],[.385,.545],[.37,.49]]],
    ['枫树',[[.555,.57],[.59,.55],[.63,.605],[.61,.645],[.57,.64],[.555,.57]]],
    ['蓝紫花丛',[[.533,.525],[.59,.565],[.574,.645],[.54,.65],[.533,.525]]],
  ]){
    await click('参考图板')
    await page.locator('.photo').first().click()
    await click('圈选  L')
    await trace(page.locator('.drawable'),shape)
    await click('返回三维场景')
    await click('在笔迹上分布资产')
    await page.getByRole('button',{name:asset,exact:true}).click()
    await decide();await page.keyboard.press('Escape')
  }
  await shot('10-understory')
  await download('保存工程 Ctrl+S','grove.zaojing')
  await click('环境设置')
  if(!await field('季节').isVisible())await click('环境设置')
  await choice('季节','autumn')
  await click('傍晚')
  await page.getByLabel('时间值').fill('17.1')
  await page.getByLabel('草量值').fill('0.92')
  await page.getByLabel('雾气值').fill('0.26')
  await page.getByLabel('湿度值').fill('0.42')
  await click('预览环境');await decide()
  await camera([3.5,3,13],[0,2.7,-3])
  await page.getByPlaceholder('机位名称').fill('门前')
  await click('保存当前机位');await decide()
  await click('收起右栏')
  await shot('11-light')
  for(const [name,u,v] of [['旅行箱',.676,.65],['木箱',.715,.67],['藤筐',.30,.67],['木桶',.26,.66]]){
    await click('素材库')
    const filter=page.getByPlaceholder(/找素材/)
    await filter.fill(name)
    await page.locator('.gallery button').first().click()
    const view=await canvas.boundingBox()
    await page.mouse.click(view.x+view.width*u,view.y+view.height*v)
    await decide()
    await page.keyboard.press('Escape')
  }
  await click('收起右栏')
  await shot('12-details')
  await picture('front')
  await camera([.7,2.9,-16],[0,2.6,-2])
  await page.getByPlaceholder('机位名称').fill('背后')
  await click('保存当前机位');await decide();await click('收起右栏')
  await picture('reverse');await shot('13-reverse')
  await camera([0,2,-3.8],[2.7,1.2,-4.5])
  await click('收起右栏')
  for(const [name,u,v] of [['茶桌',.47,.69],['木凳',.27,.77],['油灯',.49,.49]]){
    await click('素材库')
    await page.getByPlaceholder(/找素材/).fill(name)
    await page.locator('.gallery button').first().click()
    const view=await canvas.boundingBox()
    await page.mouse.click(view.x+view.width*u,view.y+view.height*v)
    await decide();await page.keyboard.press('Escape')
  }
  await click('收起右栏')
  await shot('13-room');await picture('room')
  await camera([0,2,12],[0,1.6,-4])
  await page.getByPlaceholder('机位名称').fill('上路')
  await click('保存当前机位');await decide();await click('收起右栏')
  await download('保存工程 Ctrl+S','mountain.zaojing')
  const read=async file=>JSON.parse(strFromU8(unzipSync(await readFile(join(reports,file)))['world.json']))
  const saved=await read('mountain.zaojing')
  assert.equal(saved.boards[0].pins.length,2)
  assert.equal(saved.nodes.find(n=>n.body.kind==='building').body.wall,'plaster')
  assert.ok(saved.nodes.find(n=>n.body.kind==='building').locked)
  const porch=saved.nodes.find(n=>n.body.kind==='building')
  assert.equal(porch.body.entry,'through')
  const props=saved.nodes.filter(n=>n.body.kind==='prop')
  assert.equal(props.length,7)
  assert.ok(props.slice(0,4).every(n=>n.position[1]<.5),'detached prop')
  // An attached lamp stores its pose relative to the table, even on raised floors.
  assert.equal(props[6].rest,props[4].id)
  const {byId}=compile(saved)
  const lampY=byId.get(props[6].id).position[1],deskY=byId.get(props[4].id).position[1]
  assert.ok(Math.abs(lampY-deskY-.8)<.025,'lamp should sit on the table')
  await click('新建工程');await decide()
  await page.locator('input[aria-label="打开工程"]').setInputFiles(join(reports,'mountain.zaojing'));await decide()
  await download('保存工程 Ctrl+S','roundtrip.zaojing')
  assert.deepEqual(await read('roundtrip.zaojing'),saved)
  await shot('14-reopen')
  await click('走进去')
  await page.keyboard.down('w');await wait(8100);await page.keyboard.up('w')
  await shot('15-walk')
  await page.keyboard.press('Escape')
  await click('试走')
  const map=await page.getByLabel('通行俯视图').boundingBox()
  for(const z of [10,-10]){
    await page.mouse.click(map.x+map.width*.5,map.y+map.height*(.5+z/saved.terrain.span))
    await wait(300)
  }
  await btn('下载测量 JSON').waitFor({timeout:90000})
  await shot('16-traversal')
  await download('下载测量 JSON','passage.json')
  if(stop){
    const end=stop;stop=undefined
    await end()
  }
  await click('导出');await download('跨引擎场景包','exchange.zip')
  assert.deepEqual(errors,[])
} catch(e){
  console.log((await page.locator('body').innerText()).slice(-1050))
  await snap('failure')
  throw e
}finally{
  if(stop)await stop()
  await browser.close()
}
