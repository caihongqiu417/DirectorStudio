/** Player-side creation. An empty tab, a vague sentence, and room for a friend.
 * The harness measures the downloaded map. It never writes editor state. */
import {base} from './driver.mjs'
import {browser,page,save,btn,click,shot,decide,preview,hide,ready,errors,file,log,video,finish,startFilm,capture} from './flora-tools.mjs'
import {compile,worldXZ} from '../dist/sdk/index.js'
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const info=await(await fetch(base+'/api/status')).json()
assert.ok(info.local&&info.ready)
const ask='我想在山脚下开一家暖和的小店'
const party='想给朋友过个生日，弄点甜的吧'
log.model=info.model
try{
  if(video)await startFilm('play')
  await page.goto(base);await ready()
  assert.equal((await save('blank')).nodes.length,0)
  await page.getByLabel('场景指令').fill(ask)
  await shot('00-ask')
  await click('生成预览')
  await page.locator('[data-review],.notification.error,.clarify').first().waitFor({timeout:90000})
  await shot('01-suggestion')
  await preview()
  await click('看布局');await shot('02-layout')
  await click('看全貌')
  await decide()
  const first=await save('building'),built=first.nodes.filter(n=>n.body.kind==='building')
  assert.equal(built.length,1)
  const house=built[0],building=house.body
  assert.ok(first.terrain.relief>0)
  assert.notEqual(building.entry,'closed')
  await shot('03-place')
  await click('从上看');await hide()
  await click('素材库');await click('我的搭配')
  await page.getByLabel('搜索我的搭配').fill(party)
  await click('帮我挑');await ready()
  await shot('04-pick')
  await click('试放 给朋友的茶点');await ready()
  const box=await page.getByLabel('三维视口').boundingBox()
  const scale=Math.min(box.width,box.height)/(first.terrain.span*1.06)
  const attempts=log.attempts=[]
  for(const [side,dist] of [[1,3],[-1,3],[-1,5],[1,5],[1,7],[-1,7],[.5,4],[-.5,4]]){
    const p=worldXZ(house,[side*building.width*.35,building.depth/2+dist])
    const x=box.x+box.width/2+p[0]*scale,y=box.y+box.height/2+p[1]*scale
    await page.mouse.move(x,y,{steps:8});await page.waitForTimeout(250)
    await page.mouse.click(x,y);await ready()
    const ok=await btn('确认写入').isVisible()
    attempts.push({p,ok,message:ok?'':await page.locator('.notification.error').allInnerTexts()})
    if(ok)break
    if(attempts.length===1)await shot('first-issue')
    if(await btn('帮我找附近空地').isVisible()){
      await click('帮我找附近空地');await ready()
      const found=await btn('确认写入').isVisible()
      attempts.push({near:p,ok:found,message:await page.locator('.setDistance,.notification.error').allInnerTexts()})
      if(found)break
    }
    if(await page.getByLabel('各自落地').isVisible()&&!await page.getByLabel('各自落地').isChecked())await page.getByLabel('各自落地').check()
  }
  assert.ok(attempts.at(-1).ok,JSON.stringify(attempts))
  await click('自由看');await click('看改动')
  await shot('05-proposal')
  await click('对照原版');await shot('06-compare');await click('返回预览')
  await decide()
  const pair=await save('pair')
  assert.deepEqual(pair.nodes.find(n=>n.id===house.id),house)
  assert.equal(pair.nodes.length,first.nodes.length+10)
  await hide()
  async function garden(points,species,count,key){
    await page.keyboard.press('Escape')
    await hide();await click('从上看');await click('画线  P')
    const r=await page.getByLabel('三维视口').boundingBox()
    const xy=point=>{
      const [u,v]=worldXZ(house,point)
      return [r.x+r.width/2+u*scale,r.y+r.height/2+v*scale]
    }
    await page.mouse.move(...xy(points[0]));await page.mouse.down()
    for(const p of points.slice(1))await page.mouse.move(...xy(p),{steps:6})
    await page.mouse.up()
    await click('摆一排')
    for(const [i,name] of species.entries()){
      if(i)await click('再混一种')
      await page.getByLabel('找要摆的东西').fill(name)
      await click('沿线摆'+name);await preview()
    }
    await page.getByLabel('一共摆几件').fill(String(count))
    await click('试摆这个数量');await preview()
    await click('大小和方向有点变化');await preview()
    await shot(key)
    await decide();await hide()
  }
  await garden([[-18,6],[-21,-10],[-12,-22],[3,-19],[14,-23],[21,-12],[23,4]],['冷杉'],24,'trees')
  await garden([[-9,10],[-11,2],[-9,-9],[-2,-12],[7,-9],[12,0],[10,8]],['枫树','白桦'],12,'color')
  await page.keyboard.press('Escape')
  await click('自由看')
  await click('环境设置')
  await page.getByLabel('季节',{exact:true}).selectOption('autumn')
  await page.getByLabel('时间值',{exact:true}).fill('17.6')
  await page.locator('.inspector label.field').filter({hasText:'名称'}).first().locator('input').fill('给你留了茶')
  await click('预览环境')
  await shot('07-autumn')
  await decide();await hide()
  const world=await save('lit'),site=compile(world)
  const table=site.objects.find(n=>n.name==='茶桌')
  const [x,y,z]=table.position
  const view=(dx,dz,h)=>{const [u,v]=worldXZ(house,[dx,dz]);return [x+u-house.position[0],y+h,z+v-house.position[2]]}
  await capture('08-front',[view(1.45,2.35,1.72),[x,y+.94,z],50],'等你来')
  await capture('09-back',[view(-1.38,-1.75,1.35),[x,y+.88,z],52])
  await capture('10-far',[view(5.4,9,4.2),[house.position[0],y+1.2,house.position[2]+1],54])
  const final=await save('shop')
  await page.reload();await ready()
  assert.deepEqual(await save('restored'),final)
  await shot('11-reopened')
  log.result={nodes:final.nodes.length,building:house,table:table.position,terrain:world.terrain.form,sky:world.sky}
  assert.deepEqual(errors,[])
  log.pass=true
}catch(e){
  log.error=String(e).slice(0,850)
  await page.screenshot({path:file('failure.jpg')})
  throw e
}finally{
  await finish().catch(e=>{log.videoError=e.message})
  await writeFile(file('trace.json'),JSON.stringify(log,null,2),{flag:'wx'})
  await browser.close()
}
