import {read,log,file,page,browser,snap,errors,btn,click,ready,step,shot,preview,decide,down,save,open,hide,draw,finish,capture,plants,startFilm,video,src} from './flora-tools.mjs'
import {compile,readExchange} from '../dist/sdk/index.js'
import {readFile,writeFile} from 'node:fs/promises'
import {unzipSync,strFromU8} from 'fflate'
import {base} from './driver.mjs'
import assert from 'node:assert/strict'

async function spread(area,name,plate){
  await draw(area)
  await click('在笔迹上分布资产')
  await page.locator('.gallery button').filter({has:page.getByText(name,{exact:true})}).click({timeout:8500})
  await preview();await shot(plate);await decide()
}
const ink=async id=>{
  const box=await page.getByLabel('三维视口').boundingBox()
  const x=box.x+box.width*.5,y=box.y+box.height*.5
  await page.mouse.move(x-40,y)
  await page.mouse.down()
  for(let i=0;i<17;i++)await page.mouse.move(x-40+i*5,y+Math.sin(i/5)*3)
  await page.mouse.up()
  if(!await btn('提取为独立物件').isVisible()){
    await page.waitForTimeout(380)
    if(!await btn('提取为独立物件').isVisible())return false
  }
  await shot('picked')
  await click('提取为独立物件');await preview();await shot('isolate')
  await decide()
  const moved=await save('isolated')
  const chosen=moved.nodes.at(-1)
  assert.equal(chosen.body.asset,'poppy')
  assert.ok(moved.nodes.find(n=>n.id===id).body.excluded.length===1)
  log.picked=chosen
  return true
}
try{
  await page.goto(base);await ready()
  if(video)await startFilm('detail')
  await open(src)
  const initial=await read(src)
  const spring=initial.sky.season==='spring'
  if(spring){
    await spread([[-.439,-.34],[.434,-.34],[.43,-.08],[.26,-.15],[.12,-.1],[-.09,-.094],[-.25,-.099],[-.402,.11]],'花树','blossoms')
    await spread([[.18,-.245],[.38,-.11],[.44,.22],[.20,.2],[.14,.025]],'白桦','birch')
    await spread([[-.425,-.2],[-.17,-.15],[-.21,.08],[-.28,.21],[-.45,.18]],'青苔石群','stones')
    await spread([[-.36,-.084],[-.24,-.06],[-.19,.16],[-.29,.18],[-.4,.113]],'蕨类','ferns')
    await spread([[.07,-.1],[.27,-.175],[.31,.12],[.26,.223],[.13,.19]],'白雏菊','white')
  }
  const scene=await save('dressed')
  const id=scene.nodes.find(n=>n.body.assets?.includes('poppy')).id
  const site=compile(scene)
  const [cx,cy,cz]=site.objects.find(n=>n.body.kind==='building').position
  const pt=(x,z,h)=>[x,site.ground.height([x,z])+h,z]
  const candidates=plants(scene,id).sort((a,b)=>Math.hypot(a.position[0]-4,a.position[2]-7)-Math.hypot(b.position[0]-4,b.position[2]-7))
  await hide()
  await page.keyboard.press('Escape')
  await click('自由看')
  let picked=false
  for(const n of candidates.slice(0,3)){
    const [x,y,z]=n.position,h=n.scale[1]*.68
    await capture('close',[[x,y+h*1.32,z+.64*h],[x,y+h*.825,z],42])
    await click('笔刷  B');await click('选择可见物件')
    if(await ink(id)){picked=true;break}
    await page.keyboard.press('Escape');await hide()
  }
  assert.ok(picked,'请检查风动近景拾取')
  await click('撤销 Ctrl+Z');await decide()
  assert.deepEqual(await save('unsplit'),scene)
  await page.keyboard.press('Escape')
  if(video)await finish()
  const views=spring?[
    ['slope',[pt(5.8,11.8,1.03),[cx,cy+2.25,cz],48],'花间'],
    ['road',[pt(.9,15,1.55),[cx+.85,cy+2.4,cz],47],'进谷'],
    ['reverse',[pt(4.8,-14,1.45),[cx+1.4,cy+2.1,cz],49],'林间回看'],
    ['meadow',[pt(-3.95,12.8,.72),[cx,cy+1.75,cz],55],'草间']
  ]:[
    ['slope',[pt(6.1,14,.91),[cx,cy+2.35,cz],51],'花间'],
    ['road',[pt(0,18,1.55),[cx,cy+2.5,cz],46],'进谷'],
    ['reverse',[pt(-6,-21,1.2),[cx,cy+2.42,cz],52],'林间回看'],
    ['meadow',[pt(-4.7,14.8,.75),[cx,cy+2,cz],52],'草间']
  ]
  for(const v of views)await capture(...v)
  const final=await save('garden')
  log.views=views
  log.counts=Object.fromEntries(scene.nodes.filter(n=>n.body.kind==='scatter').map(n=>[n.id,{name:n.name,count:plants(scene,n.id).length}]))
  await open(file('garden.zaojing'));assert.deepEqual(await save('reopened'),final)
  await click('导出')
  const pack=unzipSync(await readFile(await down('garden.zip','跨引擎场景包')))
  log.exchange=readExchange(JSON.parse(strFromU8(pack['manifest.json']))).nodes.length
  await capture('entry',[pt(0,spring?18:23,1.6),[cx*.28,cy+1.6,cz],60])
  await click('走进去');await page.keyboard.press('Tab')
  if(video)await startFilm('walk')
  await page.waitForTimeout(700)
  await page.keyboard.down('w');await page.waitForTimeout(4300);await page.keyboard.up('w')
  await page.mouse.move(1330,412);await page.mouse.down()
  for(let i=1;i<=90;i++){await page.mouse.move(1330-i*8.7,412);await page.waitForTimeout(22)}
  await page.mouse.up()
  await page.waitForTimeout(900)
  if(video)await finish()
  assert.deepEqual(errors,[])
  log.ok=true
}catch(e){log.error=String(e);await snap('failure');throw e}
finally{
  await writeFile(file('trace.json'),JSON.stringify(log,null,2))
  await finish()
  await browser.close()
}
