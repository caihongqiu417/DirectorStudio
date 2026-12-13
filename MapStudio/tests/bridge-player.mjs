/** Compare clearance by editing only the lateral position or elevation
 * of an overpass. Test both authoring directions with the public worker. */
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {Session,blank,compile,compileLandform,readExchange} from '../dist/sdk/index.js'
import {AssemblyBook,buildAssembly} from '../dist/sdk/assembly/index.js'
import {base} from './driver.mjs'
import {page,browser,log,ready,open,shot,down,click,errors,file,hide,snap,btn} from './flora-tools.mjs'
async function measure(key,path,span,points){
  await hide();await open(path);await click('试走')
  const settings=page.locator('.inspector details').filter({hasText:'更多设置'}).first()
  if(!await settings.evaluate(n=>n.open))await settings.locator('summary').first().click()
  await settings.locator('select').selectOption('links')
  await settings.locator('summary').first().click()
  const map=page.getByLabel('通行俯视图')
  await map.scrollIntoViewIfNeeded()
  const box=await map.boundingBox()
  for(const [x,z] of points){
    await page.mouse.click(box.x+box.width*(.5+x/span),box.y+box.height*(.5+z/span))
    await page.waitForTimeout(200)
  }
  await btn('下载测量 JSON').waitFor({timeout:20000})
  await shot(key)
  const data=JSON.parse(await readFile(await down(key+'-walk.json','下载测量 JSON')))
  assert.equal(data.rules.mode,'links')
  log.tests.push({key,from:data.from,to:data.to,pass:!!data.forward,examples:data.examples.slice(0,2)})
  console.log(JSON.stringify(log.tests.at(-1)))
  return data
}
try{
  log.tests=[]
  await page.goto(base);await ready()
  for(const reverse of [false,true])for(const [name,x,lift] of [['clear',-2.75,2],['pier',.41,2],['beam',-2.75,.9]]){
    const key=name+(reverse?'-back':'')
    const sign=reverse?-1:1
    const s=new Session(blank('立体交叉',347,'bridge'))
    const p=s.propose([{op:'terrain',values:{span:64}},
      {op:'insert',node:{id:'deck',name:'高架',position:[0,lift,0],
        body:{kind:'path',use:'bridge',width:3.2,points:[[-11*sign,0],[11*sign,0]]}}},
      {op:'insert',node:{id:'lane',name:'下方道路',body:{kind:'path',width:1.5,border:false,points:[[x,-10*sign],[x,10*sign]]}}}])
    const world=s.approve(p.id)
    await writeFile(file(key+'.json'),JSON.stringify(world))
    const data=await measure(key,file(key+'.json'),64,[[x,-10*sign],[x,10*sign]])
    const site=compileLandform(world)
    log.tests.at(-1).solids=site.obstacles.length
    assert.equal(!!data.forward,name==='clear')
    assert.equal(!!data.reverse,name==='clear')
    if(name==='clear')assert.ok(data.forward.walk.maxError<.001)
    else assert.ok(data.examples.some(e=>e.blocker==='deck'&&e.reason===(name==='pier'?'obstacle':'overhead')))
    if(key==='beam'){
      await click('导出')
      const zip=unzipSync(await readFile(await down('bridge.zip','跨引擎场景包')))
      const doc=readExchange(JSON.parse(strFromU8(zip['manifest.json'])))
      assert.deepEqual(doc.obstacles,JSON.parse(JSON.stringify(site.obstacles,(k,v)=>k==='bridgePart'?undefined:v)))
      assert.equal(doc.nodes.find(n=>n.id==='deck').collision,'floor')
      assert.equal(doc.markers.length,2)
    }
  }
  const book=new AssemblyBook(blank('组合走廊',347,'test'))
  const parts=buildAssembly(compile(book.session.world),{points:[[-8,0],[8,0]]},
    {kind:'corridor',width:3,lift:.24,height:2.8,gap:0,roof:true})
  book.session.approve(book.stage(parts,'走廊').id)
  const {world,manifest}=book.save()
  const source=file('hall.zaojing')
  const bytes=strToU8(JSON.stringify(manifest))
  await writeFile(source,zipSync({'world.json':strToU8(JSON.stringify(world)),'assemblies.json':bytes}))
  const hall=await measure('hall',source,world.terrain.span,[[-5,0],[5,0]])
  for(const trip of [hall.forward,hall.reverse]){
    assert.ok(trip&&trip.points.every(p=>Math.abs(p[1]-.24)<.00001))
    assert.ok(trip.walk.maxError<.001&&trip.minHeadroom>2&&trip.minHeadroom<3)
    assert.ok(Math.abs(trip.minWidth-(3-2*.28-2*Math.abs(hall.from[2])))<.01)
  }
  const reopened=unzipSync(await readFile(await down('reopened.zaojing')))
  assert.deepEqual(reopened['assemblies.json'],bytes)
  await click('导出')
  await page.getByText(/想继续改拼装/).waitFor()
  await shot('export-info')
  assert.deepEqual(errors,[])
  log.pass=true
}catch(e){await snap('error');throw e}
finally{await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2));await browser.close()}
