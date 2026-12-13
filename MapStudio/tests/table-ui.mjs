/** Real canvas, text service, inspector, project and portable scene downloads. */
import {read,log,file,page,browser,snap,errors,btn,click,ready,step,shot,preview,decide,down,save,open,speak,hide,draw,finish,capture,startFilm,video,src} from './flora-tools.mjs'
import {writeFile} from 'node:fs/promises'
import {compile} from '../dist/sdk/index.js'
import {base} from './driver.mjs'
import assert from 'node:assert/strict'
const pick=async name=>{
  if(!await page.locator('.leafTitle').first().isVisible())await click('我的物件')
  await page.locator('.leafTitle').filter({has:page.getByText(name,{exact:true})}).first().click({timeout:5500})
  await btn('预览修改').waitFor({timeout:4800})
}
const precise=async(x,yaw)=>{
  const input=page.getByLabel('位置 · mX',{exact:true})
  if(!await input.isVisible())await page.getByText('精确调整位置、方向和大小',{exact:true}).first().click()
  await input.fill(String(x))
  await page.getByLabel('旋转 · °Y',{exact:true}).fill(String(yaw))
  await click('预览修改')
}
const panel=async(asset,side)=>{
  await page.getByLabel('要摆的东西').selectOption(asset,{timeout:5000})
  await page.getByLabel('摆在哪里').selectOption(side)
  await page.waitForTimeout(430)
  await shot('panel-'+asset)
  await click('预览摆放')
  assert.match(await preview(),/一起移动/)
}
const worldPose=(doc,id)=>compile(doc).byId.get(id)
const desk=src?'茶桌':'办公桌'
try{
  await page.goto(base);await ready()
  if(video)await startFilm()
  await shot('00-empty')
  if(src){
    await open(src)
    const before=await read(src)
    await pick('油灯');await click('聚焦所选');await shot('01-handplaced')
    await click('跟着 茶桌 一起移动');await preview();await shot('02-attach');await decide()
    const attached=await save('linked')
    for(const n of before.nodes){
      const a=worldPose(before,n.id),b=worldPose(attached,n.id)
      assert.deepEqual(a?.position,b?.position)
      assert.deepEqual(a?.rotation,b?.rotation)
    }
  }else{
    await speak('ground','做一片边长六十米的山谷，高差八米，地面是草地，长满野草。','01-ground')
    await speak('add','从南到北修一条四米宽的石板路，路旁建一座两层的木客栈。','02-layout')
    await click('看布局');await shot('03-layout');await click('看全貌')
    await speak('weather','秋天的下午四点半，风大一点，薄雾。','04-light')
    await draw([[-.39,-.25],[.39,-.25],[.31,-.11],[-.36,-.075]])
    await click('在笔迹上分布资产')
    await page.locator('.gallery button').filter({has:page.getByText('枫树',{exact:true})}).click({timeout:8500})
    await decide()
    await draw([[-.27,-.08],[.29,-.08],[.24,.115],[-.18,.18]])
    await speak('plant','把金黄菊和绯红虞美人混种在一起，疏密调到85%。','05-flowers')
    await hide();await page.keyboard.press('Escape');await click('从上看')
    await click('素材库')
    await page.locator('.gallery button').filter({has:page.getByText(desk,{exact:true})}).click({timeout:8500})
    await hide();await page.waitForTimeout(470)
    const rect=await page.getByLabel('三维视口').boundingBox(),u=Math.min(rect.width,rect.height)/1.06
    const plain=await save('plain'),building=compile(plain).objects.find(n=>n.body.kind==='building')
    await page.mouse.click(rect.x+rect.width/2+u*(building.position[0]>0?-.078:.078),rect.y+rect.height/2+u*.064)
    await preview();await shot('06-add');await decide()
    await click('自由看')
  }
  await pick(desk);await click('聚焦所选')
  const initial=await save('bare')
  const parent=initial.nodes.find(n=>n.name===desk)
  const id=parent.id,[x,y,z]=worldPose(initial,id).position
  const front=src?[[x-1.35,y+1.62,z+1.62],[x-.15,y+.91,z],47]:[[x+1.05,y+1.45,z+1.8],[x,y+.93,z],45]
  const shift=src?-.62:.3
  await capture('before',front)
  await pick(desk)
  await panel(src?'bowl':'vase','right')
  await shot('07-compare')
  await click('对照原版');await ready();await shot('08-original')
  await click('返回预览');await ready();await decide(false)
  assert.deepEqual(await save('discarded'),initial)
  await panel(src?'bowl':'vase','right');await decide()
  await pick(desk);await click('说说要摆什么')
  assert.equal(await page.getByLabel('这次改什么').inputValue(),'arrange')
  await speak('arrange',src?'右边放一把水壶，左边放一本书册。':'左边放一盏油灯，中间放一本书册和一只木碗。','09-ai')
  const decorated=await save('placed')
  const props=decorated.nodes.filter(n=>n.rest===id)
  assert.equal(props.length,4)
  await capture('placed',front)
  await pick('油灯');await click('锁定');await decide()
  await pick(desk);await precise(x+shift,28)
  await page.locator('.notification.error').waitFor({timeout:5000})
  assert.match(await page.locator('.notification.error').innerText(),/锁定/)
  assert.ok(!await btn('确认写入').isVisible())
  await shot('10-protected');await click('关闭提示')
  await pick('油灯');await click('解锁');await decide()
  await pick(desk);await precise(x+shift,28)
  assert.match(await preview(),/一起变化的 4 件/)
  await shot('11-shift');await decide()
  const result=await save('shifted')
  for(const n of props){
    assert.deepEqual(result.nodes.find(m=>m.id===n.id),n)
    assert.notDeepEqual(worldPose(result,n.id).position,worldPose(decorated,n.id).position)
  }
  await click('撤销 Ctrl+Z');await decide();assert.deepEqual(await save('undo'),decorated)
  await click('重做 Ctrl+Y');await decide();assert.deepEqual(await save('redo'),result)
  await shot('12-finished');await finish()
  await capture('shifted',front,'挪动后')
  const [a,b,c]=worldPose(result,id).position
  await capture('rear',[[a-1.28,b+1.25,c-1.12],[a,b+.99,c],48],'另一边')
  await capture('close',[[a+.28,b+1.28,c+1.25],[a-.13,b+.94,c],41],'近看')
  await capture('wide',src?[[a-2.9,b+1.48,c+1.6],[a,b+1,c],53]:[[a+1.7,b+1.56,c+3.3],[a,b+1.25,c],55],'周边')
  const final=await save('room')
  await open(file('room.zaojing'))
  assert.deepEqual(await save('reopened'),final)
  await click('导出');const out=await down('room.zip','跨引擎场景包')
  assert.deepEqual(await read(out),final)
  log.poses=[initial,decorated,result].map(doc=>[parent,...props].map(n=>worldPose(doc,n.id)?.position))
  assert.deepEqual(errors,[])
  log.pass=true
}catch(e){await snap('error');throw e}
finally{
  await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2))
  try{await finish()}finally{await browser.close()}
}
