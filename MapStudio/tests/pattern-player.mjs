/** All edits go through the player controls. MAP_DIST may supply a test
 * bundle in isolation, while 47960 still handles models and asset requests. */
import assert from 'node:assert/strict'
import {join,resolve,sep} from 'node:path'
import {writeFile} from 'node:fs/promises'
import {base} from './driver.mjs'
import {buildNavigation,compileLandform,replayWalk} from '../dist/sdk/index.js'
import {log,file,page,browser,snap,errors,btn,click,ready,shot,preview,decide,save,open,
  hide,startFilm,video,finish,capture} from './flora-tools.mjs'
const rev=()=>page.locator('.app').getAttribute('data-rev')
const label=key=>page.getByLabel(key,{exact:true})
const field=name=>page.locator('.inspector label.field').filter({hasText:name})
const check=async(n)=>{
  await preview()
  await page.locator('.patternPanel').waitFor()
  assert.equal(+await label('一共摆几件').inputValue(),n)
  assert.equal(await btn('保存工程 Ctrl+S').isDisabled(),true)
}
const pick=async(name,count,sample=false)=>{
  await label('找要摆的东西').fill(name)
  await click((sample?'取样':'沿线摆')+name);await check(count)
}
const ask=async(text,count)=>{
  await page.locator('input[aria-label="说说怎么摆"]').fill(text)
  await shot('ask-'+count+'-'+log.calls.length)
  await click('按想法试摆');await check(count)
}
const amount=async count=>{
  await label('一共摆几件').fill(String(count))
  assert.ok(await btn('确认写入').isDisabled())
  await click('试摆这个数量');await check(count)
}
async function trace(pts,loop=false){
  await hide();await click('从上看')
  if(await btn('清除笔迹').isVisible())await click('清除笔迹')
  await click(loop?'圈选  L':'画线  P')
  if(loop)await click('绘制地表')
  await page.waitForTimeout(420)
  const r=await label('三维视口').boundingBox()
  const scale=Math.min(r.width,r.height)/log.span/1.06
  const xy=([x,z])=>[r.x+r.width/2+x*scale,r.y+r.height/2+z*scale]
  await page.mouse.move(...xy(pts[0]))
  await page.mouse.down()
  for(let i=1;i<pts.length;i++){
    await page.mouse.move(...xy(pts[i]),{steps:loop?2:6})
    await page.waitForTimeout(video?50:20)
  }
  await page.mouse.up()
  await btn(loop?'沿圈摆':'摆一排').waitFor({timeout:9500})
}
try{
  if(process.env.MAP_DIST&&process.env.STATIC_PREVIEW==='1'){
    const web=resolve(process.env.MAP_DIST,'web')
    log.stagedUI=true
    await page.route(base+'/**',route=>{
      const p=new URL(route.request().url()).pathname
      if(p.startsWith('/api/')||p.startsWith('/data/'))return route.continue()
      const path=resolve(web,p==='/'?'index.html':p.slice(1))
      if(!path.startsWith(web+sep)||!/[.](html|js|css)$/.test(path))return route.continue()
      return route.fulfill({path})
    })
  }
  await page.goto(base);await ready()
  if(video)await startFilm('garden')
  const empty=await save('empty')
  log.span=empty.terrain.span
  assert.equal(empty.nodes.length,0)
  await shot('00-empty')
  const track=[[0,22],[0,12],[-1,6],[0,0],[2,-9],[0,-17],[-3,-27]]
  const side=(n)=>track.map(([x,z])=>[x+n,z])
  await trace(track)
  await click('铺设道路');await preview();await shot('01-road')
  await decide()
  const road=await save('road')
  assert.equal(road.nodes.length,1)
  await trace(side(-5))
  await click('摆一排')
  await page.locator('.patternShelf .thumbnail img').first().waitFor({timeout:20000})
  await page.locator('.patternShelf .spinner').first().waitFor({state:'hidden',timeout:22000})
  await shot('02-choose')
  const before=await rev()
  await pick('枫树',5)
  await click('再混一种');await pick('白桦',5)
  await label('一共摆几件').fill('150')
  assert.ok(await btn('确认写入').isDisabled()&&await btn('试摆这个数量').isDisabled())
  await click('恢复原数量');await check(5)
  await label('一共摆几件').fill('9')
  await click('对照原版');await ready();await click('返回预览');await check(9)
  assert.ok(await btn('确认写入').isDisabled())
  await amount(9);await click('大小和方向有点变化');await check(9)
  await shot('03-mix')
  await click('对照原版');await ready();await shot('04-before')
  assert.equal(await btn('确认写入').isDisabled(),true)
  await click('返回预览');await ready()
  await click('多一件');await check(10);await click('少一件');await check(9)
  assert.equal(await rev(),before)
  await decide(false)
  assert.deepEqual(await save('discarded'),road)
  await click('摆一排')
  await ask('枫树和白桦交替摆，总共九棵',9)
  await click('大小和方向有点变化');await check(9);await shot('05-accepted-row')
  await decide()
  const left=await save('left')
  assert.deepEqual(left.nodes.slice(1).map(n=>n.body.asset),Array.from({length:9},(_,i)=>i%2?'birch':'maple'))
  await click('撤销 Ctrl+Z');await decide();assert.deepEqual(await save('undo'),road)
  await click('重做 Ctrl+Y');await decide();assert.deepEqual(await save('redo'),left)
  await trace(side(5));await click('摆一排')
  await pick('枫树',5,true)
  await click('再混一种');await pick('柳树',5)
  await amount(8);await click('大小和方向有点变化');await check(8);await decide()
  await trace([[-26,-26],[-19,-31],[-6,-34],[13,-31],[27,-25],[28,-7]])
  await click('摆一排');await pick('冷杉',5);await amount(17)
  await click('大小和方向有点变化');await check(17);await decide()
  const circle=Array.from({length:22},(_,i)=>[14+5.2*Math.sin(i*Math.PI/11),-5+5.2*Math.cos(i*Math.PI/11)])
  await trace(circle,true);await shot('06-ring')
  await click('沿圈摆')
  await ask('长椅和盆栽轮流放，围一圈，一共八件，朝里面',8)
  await click('看改动');await ready()
  const calls=log.calls.length
  await click('说说怎么摆');await ask('改成十件，朝左',10)
  assert.equal(await label('面向哪里').inputValue(),'left')
  await click('说说怎么摆');await ask('改成八件，再转向外侧',8)
  assert.equal(await label('面向哪里').inputValue(),'outward')
  assert.equal(log.calls.length,calls)
  await shot('07-out')
  await label('面向哪里').selectOption('inward');await check(8);await shot('08-in')
  await decide()
  const circleScene=await save('seats')
  const seats=circleScene.nodes.slice(-8)
  for(const [i,n] of seats.entries()){
    assert.equal(n.body.asset,i%2?'plant':'bench')
    const angle=n.rotation[1]*Math.PI/180
    const dot=(14-n.position[0])*Math.sin(angle)+(-5-n.position[2])*Math.cos(angle)
    assert.ok(dot>3.8,JSON.stringify({name:n.name,p:n.position,yaw:n.rotation[1],dot}))
  }
  await page.keyboard.press('Escape')
  await capture('09-garden',[[13,2,3],[14,1,-5],58])
  await trace(side(-3.2))
  await click('摆一排');await pick('蓝紫花丛',5);await amount(44)
  await click('再混一种');await pick('金盏花丛',44)
  await click('大小和方向有点变化');await check(44);await decide()
  await trace(side(3.2))
  await click('摆一排');await label('找要摆的东西').fill('蕨类')
  await btn('沿线摆蕨类 · 第 2 款').waitFor({timeout:6500})
  await shot('09-pick-style')
  await click('沿线摆蕨类 · 第 2 款');await check(5);await amount(41)
  await click('再混一种');await pick('野草',41)
  await click('大小和方向有点变化');await check(41);await decide()
  await click('自由看')
  await page.keyboard.press('Escape')
  const cam=[[0,1.74,17],[0,2.5,-5],62]
  await capture('10-early',cam)
  await click('环境设置')
  await field('地貌').locator('select').selectOption('valley')
  await field('高差').locator('input[type=number]').fill('18')
  await field('名称').locator('input').fill('风过枫径')
  await click('预览环境');await preview();await shot('10-valley-preview')
  await decide();await hide()
  const valley=await save('valley')
  assert.equal(valley.title,'风过枫径')
  assert.equal(valley.terrain.relief,18)
  assert.equal(valley.terrain.form,'valley')
  await capture('10-valley',cam)
  await click('环境设置')
  await click('傍晚')
  await field('季节').locator('select').selectOption('autumn')
  for(const [name,val] of [['草量',.6],['雾气',.16],['冷暖',.14],['云量',.26]])
    await field(name).locator('input[type=number]').fill(String(val))
  await click('预览环境');await preview();await shot('11-light')
  await decide();await hide()
  await capture('12-walk',cam,'傍晚散步')
  await capture('13-reverse',[[.5,1.72,-13],[0,2.5,12],63])
  await capture('14-overview',[[28,22,26],[3,1,-6],54])
  const world=await save('garden')
  assert.ok(world.nodes.slice(-41).every((n,i)=>i%2?n.body.asset==='weed':n.body.asset==='fern'&&n.body.variant===1))
  assert.deepEqual(world.nodes.slice(0,left.nodes.length),left.nodes)
  assert.equal(world.nodes.length,128)
  assert.equal(new Set(world.nodes.map(n=>n.id)).size,world.nodes.length)
  const site=compileLandform(world),roadId=road.nodes[0].id,rules={mode:'paths'}
  const graph=buildNavigation(site,{worldId:world.id,markers:[{id:'a',path:roadId,t:0},{id:'b',path:roadId,t:1}]},rules)
  log.routes=[]
  for(const [from,to] of [['a','b'],['b','a']]){
    const trip=graph.route(from,to)
    assert.ok(trip,JSON.stringify(graph.rejections.slice(0,2)))
    const {endError,maxError}=replayWalk(site,trip,rules)
    assert.ok(maxError<.001&&endError<.001)
    log.routes.push({length:trip.length,maxError,endError})
  }
  await open(file('garden.zaojing'));await hide();await shot('15-reopened')
  assert.deepEqual(await save('again'),world)
  await click('走进去');await page.keyboard.down('w')
  await page.waitForTimeout(4400);await shot('16-stroll')
  await page.waitForTimeout(4600);await page.keyboard.up('w');await shot('17-stroll')
  assert.deepEqual(errors,[])
  log.pass=true
}catch(e){
  await snap('error')
  console.log((await page.locator('main').innerText()).slice(-430))
  throw e
}finally{
  await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2))
  try{await finish()}finally{await browser.close()}
}
