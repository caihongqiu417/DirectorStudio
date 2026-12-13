/** Start in an empty browser profile. Use only visible controls, anonymous
 * reference image pixels and downloaded projects for the assertions. */
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {base,reports} from './driver.mjs'
import {compile} from '../dist/sdk/index.js'
import {log,file,page,browser,snap,errors,btn,click,ready,shot,preview,decide,
  save,open,hide,finish,capture,startFilm,video} from './flora-tools.mjs'

const original=join(reports,'..',process.env.FRAMES||'visual-transfer01')
const cases=JSON.parse(await readFile(join(original,'cases.json'),'utf8'))
const {size}=JSON.parse(await readFile(join(original,'audit.json'),'utf8'))
log.lookup=[]
async function query(buffer){
  const input=page.locator('input[type=file][aria-label="本机以图查找"]')
  await listen(()=>input.setInputFiles({name:'画面.png',mimeType:'image/png',buffer}))
  await btn('框选物件').waitFor({timeout:12500})
}
async function listen(action){
  const [r]=await Promise.all([page.waitForResponse(r=>r.url()===base+'/api/search',{timeout:90000}),action()])
  const result=await r.json()
  assert.ok(r.ok(),result.error)
  log.lookup.push({...result,matches:result.matches[0].slice(0,5)})
  await ready()
}
async function place(){
  await hide();await page.waitForTimeout(260)
  const view=await page.getByLabel('三维视口').boundingBox()
  await page.mouse.click(view.x+view.width*.54,view.y+view.height*.505)
  await preview()
}
try{
  await page.goto(base);await ready()
  if(video)await startFilm()
  await shot('00-blank')
  const blank=await save('empty')
  assert.equal(blank.nodes.length+blank.assets.length+blank.boards.length,0)
  const sample=cases.find(c=>c.items.some(i=>i.asset==='bag'&&i.variant===1))
  const target=sample.items.find(i=>i.asset==='bag')
  await click('素材库')
  await query(await readFile(join(original,sample.image)))
  await shot('01-library')
  await click('框选物件')
  const frame=page.getByLabel('图片查找范围')
  await frame.locator('img').evaluate(im=>im.decode())
  const r=await frame.boundingBox()
  const [x,y,u,v]=target.box.map((n,i)=>Math.round(n*100/size[i%2])/100)
  await page.mouse.move(r.x+u*r.width,r.y+v*r.height)
  await page.mouse.down()
  await page.mouse.move(r.x+x*r.width,r.y+y*r.height,{steps:24})
  await page.mouse.up()
  await shot('02-region')
  await listen(()=>click('只找框里的物件'))
  await btn('重新框选').waitFor({timeout:8500})
  await shot('03-matches')
  const hit=log.lookup.at(-1).matches[0]
  assert.equal(hit.id,target.asset);assert.equal(hit.variant,target.variant)
  const first=page.locator('.gallery button').first()
  assert.match(await first.innerText(),/旅行箱.*2/)
  await first.click()
  await place()
  await shot('04-draft')
  await click('对照原版');await ready();await shot('05-compare')
  await click('返回预览');await ready();await decide(false)
  assert.deepEqual(await save('discarded'),blank)
  await click('素材库')
  // Re-query if closing the drawer unmounted the library.
  if(!await btn('重新框选').isVisible()){
    await query(await readFile(join(original,sample.image)))
    await click('框选物件')
    await frame.locator('img').evaluate(im=>im.decode())
    await page.mouse.move(r.x+x*r.width,r.y+y*r.height);await page.mouse.down()
    await page.mouse.move(r.x+u*r.width,r.y+v*r.height,{steps:14});await page.mouse.up()
    await listen(()=>click('只找框里的物件'))
    await btn('重新框选').waitFor()
  }
  await first.click();await place();await decide()
  const doc=await save('placed')
  assert.equal(doc.nodes.length,1);assert.equal(doc.boards.length,0)
  const [n]=doc.nodes
  assert.equal(n.body.asset,target.asset);assert.equal(n.body.variant,target.variant)
  const [a,b,c]=compile(doc).byId.get(n.id).position
  const front=[[a+.56,b+.59,c+1.07],[a,b+.25,c],42]
  const rear=[[a-.52,b+.53,c-1.03],[a,b+.24,c],41]
  await capture('06-front',front);await capture('07-back',rear)
  await open(file('placed.zaojing'))
  assert.deepEqual(await save('reopened'),doc)
  await capture('08-reopened',front)
  // Bring a project with a private GLB and a different scene into the same
  // browser. No filename, credit or user-assigned tag is sent to lookup.
  await open(join(reports,'..','table-import01','stand.zaojing'))
  const before=await save('custom')
  await hide();await click('素材库')
  await query(await readFile(join(reports,'..','table-import01','11-back.png')))
  await shot('09-custom')
  const matches=log.lookup.at(-1).matches
  log.privateRank=matches.findIndex(m=>m.id===before.assets[0].id)+1
  assert.deepEqual(await save('after-query'),before)
  assert.deepEqual(errors,[])
  log.pass=true
}catch(e){await snap('error');throw e}
finally{
  await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2))
  try{await finish()}finally{await browser.close()}
}
