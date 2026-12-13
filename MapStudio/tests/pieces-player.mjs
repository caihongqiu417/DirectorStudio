/** A small garden pavilion assembled entirely from the visible tool palette.
 * Dimensions and composition here are authored test content only. */
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {base} from './driver.mjs'
import {compile,buildNavigation,replayWalk} from '../dist/sdk/index.js'
import {log,file,page,browser,snap,errors,btn,click,ready,shot,preview,decide,save,open,
  hide,startFilm,video,finish} from './flora-tools.mjs'
const field=name=>page.getByLabel(name,{exact:true})
const rev=()=>page.locator('.app').getAttribute('data-rev')
const active=async name=>(await btn(name).getAttribute('aria-pressed'))==='true'
const count=async()=>Number(await page.locator('.buildBar').getAttribute('data-build-count'))
let rect,unit,total=0
async function choose(name){
  await click('换一件')
  await field('找零件').fill(name)
  await click('拿起'+name)
}
async function set(size,surface,lift=0,walkable=false){
  if(!await active('精细调整'))await click('精细调整')
  const fill=async(label,x)=>{
    const input=field(label)
    if(+await input.inputValue()===x)return
    await input.fill(String(x));await input.press('Enter')
    assert.equal(+await field(label).inputValue(),x)
  }
  for(const [i,d] of ['宽 米','深 米','高 米'].entries())await fill(d,size[i])
  await fill('抬高 米',lift)
  await field('零件材质').selectOption(surface)
  if(await field('可站上去').isVisible())await field('可站上去').setChecked(walkable)
  await click('精细调整')
}
async function put(x,z,image){
  const u=rect.x+rect.width/2+x*unit,v=rect.y+rect.height/2+z*unit
  await page.mouse.move(u,v,{steps:video?7:2})
  if(image)await shot(image)
  else if(video)await page.waitForTimeout(240)
  const now=Date.now()
  await page.mouse.click(u,v)
  await ready();await preview()
  assert.equal(await count(),++total)
  assert.equal(await rev(),'0')
  log.taps.push({x,z,total,wait:Date.now()-now})
  if(video)await page.waitForTimeout(310)
}
try{
  await page.goto(base);await ready()
  if(video)await startFilm('building')
  log.taps=[]
  await shot('00-empty')
  const original=await save('empty')
  await click('动手搭');await click('从上看');await click('对格子')
  rect=await field('三维视口').boundingBox()
  unit=Math.min(rect.width,rect.height)/(original.terrain.span*1.06)
  await set([12,6,.35],'ashlar',0,true)
  await put(0,0,'01-snap')
  await set([6,1,.18],'stone',0,true)
  await put(0,3.5)
  await choose('立柱');await set([.65,.65,4.25],'vermillion')
  for(const x of [-4,4])for(const z of [-1.5,1.5])await put(x,z)
  await click('自由看');await shot('02-pillars')
  await click('从上看');await choose('方体')
  await set([10.5,.56,.55],'wood',3.7)
  await put(0,-1.5);await put(0,1.5)
  await set([12.5,5.5,.38],'board')
  await click('精细调整')
  const lift=field('抬高 米')
  await lift.fill('4.25');await lift.press('Enter');await shot('03-edit')
  await click('精细调整');await put(0,0)
  await set([13,6,.26],'roof');await put(0,0)
  await set([11,4,.55],'roof');await put(0,0)
  await set([8.5,2,.55],'roof');await put(0,0)
  await click('自由看');await shot('04-roof')
  await click('从上看');await click('换一件');await field('找零件').fill('树')
  await shot('05-pick');await click('拿起枫树')
  await put(-8,-2)
  await click('照着摆')
  await page.mouse.move(rect.x+rect.width/2-8*unit,rect.y+rect.height/2-2*unit)
  await shot('05-sample')
  await page.mouse.click(rect.x+rect.width/2-8*unit,rect.y+rect.height/2-2*unit)
  await ready()
  assert.equal(await count(),total)
  assert.equal(await active('照着摆'),false)
  await click('小一点');await click('转 90° R');await put(9,-3)
  await click('自由看');await shot('06-with-trees')
  await click('退一件');await ready();await preview();assert.equal(await count(),total-1)
  await click('重放一件');await ready();await preview();assert.equal(await count(),total)
  await click('对照原版');await ready();await shot('07-original')
  assert.ok(await btn('确认写入').isDisabled())
  await click('返回预览');await ready();await shot('08-proposal')
  await decide()
  assert.equal(await rev(),'1')
  const world=await save('pavilion')
  assert.equal(world.nodes.length,total)
  assert.equal(new Set(world.nodes.map(v=>v.id)).size,total)
  for(const [i,n] of world.nodes.entries()){
    const {x,z}=log.taps[i]
    assert.equal(n.position[0],x)
    assert.equal(n.position[2],z)
    assert.ok(Math.abs(n.position[1]-[0,0,.35,.35,.35,.35,4.05,4.05,4.6,4.98,5.24,5.79,0,0][i])<.025,n.name+' '+n.position)
  }
  assert.equal(world.nodes.at(-1).rotation[1],90)
  assert.deepEqual(world.nodes.at(-1).body,world.nodes.at(-2).body)
  assert.deepEqual(world.nodes.at(-1).scale,[.9,.9,.9])
  const site=compile(world)
  const graph=buildNavigation(site,{worldId:world.id,markers:[{id:'a',at:[0,7]},{id:'b',at:[0,-7]}],
    links:[{id:'aisle',from:'a',to:'b',twoWay:true}]},{mode:'links'})
  log.crossings=[]
  for(const pair of [['a','b'],['b','a']]){
    const trip=graph.route(...pair)
    assert.ok(trip,JSON.stringify(graph.rejections))
    const {maxError,endError}=replayWalk(site,trip)
    assert.ok(maxError<.001&&endError<.001)
    assert.ok(trip.points.some(p=>Math.abs(p[1]-.35)<.001))
    log.crossings.push({pair,maxError,endError,ascent:trip.ascent})
  }
  await shot('09-accepted')
  await click('撤销 Ctrl+Z');await decide();assert.deepEqual(await save('undone'),original)
  await click('重做 Ctrl+Y');await decide();assert.deepEqual(await save('redone'),world)
  await open(file('pavilion.zaojing'));await hide();await shot('10-open')
  assert.deepEqual(await save('again'),world)
  await click('从上看');await click('走进去');await shot('11-inside')
  await page.keyboard.down('s');await page.waitForTimeout(3050);await page.keyboard.up('s')
  await shot('12-approach')
  await page.keyboard.down('w');await page.waitForTimeout(6000);await page.keyboard.up('w')
  await shot('13-across')
  assert.deepEqual(errors,[])
  log.pass=true
}catch(e){await snap('error');console.log((await page.locator('main').innerText()).slice(-470));throw e}
finally{await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2));try{await finish()}finally{await browser.close()}}
