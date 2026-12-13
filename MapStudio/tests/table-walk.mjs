/** First-person replays from opposite sides of a saved assembly. All
 * navigation uses workbench inputs; the SDK test separately measures stops. */
import {page,browser,errors,log,open,click,ready,save,file,snap,finish,capture,startFilm,src} from './flora-tools.mjs'
import {base} from './driver.mjs'
import {writeFile} from 'node:fs/promises'
import {compile,walk,overlaps} from '../dist/sdk/index.js'
import assert from 'node:assert/strict'

async function drag(x,y,dx,dy,n){
  await page.mouse.move(x,y)
  await page.mouse.down()
  for(let i=1;i<=n;i++){
    await page.mouse.move(x+i*dx/n,y+i*dy/n)
    await page.waitForTimeout(24)
  }
  await page.mouse.up()
}
async function forward(ms){
  await page.keyboard.down('w');await page.waitForTimeout(ms);await page.keyboard.up('w')
}
try{
  await page.goto(base);await ready()
  await open(src)
  const doc=await save('source'),site=compile(doc)
  const desk=site.byId.get(doc.nodes.find(n=>n.rest).rest)
  const [x,y,z]=desk.position
  const body=site.obstacles.find(o=>o.id===desk.id)
  const inside=doc.nodes.some(n=>n.body.kind==='building'&&Math.abs(site.byId.get(n.id).position[0]-x)<n.body.width/2)
  log.trips=[]
  for(const [key,direction] of [['front',1],['reverse',-1]]){
    if(inside&&direction<0)continue
    const distance=inside?2.68:8.1
    const from=[x,z+distance*direction]
    const baseY=site.ground.floor(from)
    const eye=[from[0],baseY+1.67,from[1]]
    const target=[x,y+.92,z]
    const begin=[from[0],baseY,from[1]]
    const step=-direction*2.7/60
    let stop=begin
    for(let frame=0;frame<240;frame++)stop=walk(site,stop,0,step)
    const clearance=(stop[2]-z)*direction
    log.trips.push({key,eye,target,begin,stop,clearance})
    assert.ok(clearance>.3&&clearance<1.6&&!overlaps(body,[stop[0],stop[2]],.279))
    assert.deepEqual(walk(site,stop,0,step),stop)
    await capture(key+'-entry',[eye,target,62])
    await click('走进去');await page.keyboard.press('Tab')
    await startFilm(key)
    await page.waitForTimeout(560)
    if(!inside)await forward(1960)
    await drag(720,292,0,141,27)
    await forward(inside?1050:1960)
    await page.waitForTimeout(400)
    await snap(key+'-stop')
    await page.waitForTimeout(650)
    await drag(820,525,0,-128,24)
    await page.keyboard.down('s');await page.waitForTimeout(460);await page.keyboard.up('s')
    await drag(direction===1?1220:300,428,-direction*413,0,66)
    await page.waitForTimeout(600)
    await snap(key+'-turn')
    if(!inside)await forward(1670)
    await page.waitForTimeout(520)
    await finish()
    await page.keyboard.press('Tab');await page.keyboard.press('Escape')
    await ready()
  }
  assert.deepEqual(await save('after'),doc)
  assert.deepEqual(errors,[])
  console.log(log.trips)
  log.pass=true
}catch(e){await snap('error');throw e}
finally{
  await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2))
  try{await finish()}finally{await browser.close()}
}
