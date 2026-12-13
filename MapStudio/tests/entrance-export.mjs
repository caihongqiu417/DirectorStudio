/** Re-open a confirmed UI project. Choose the through-building furthest
 * along a street, measure from that street past the far stairs and export
 * while the measurement still belongs to the active revision. */
import {start,base,reports} from './driver.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {compile,readWorld,readExchange,worldXZ,entrySlabs,opening} from '../dist/sdk/index.js'
import assert from 'node:assert/strict'

const source=process.argv[2]
const world=readWorld(JSON.parse(strFromU8(unzipSync(await readFile(source))['world.json'])))
const scene=compile(world)
const house=scene.objects.filter(n=>n.body.kind==='building'&&n.body.entry==='through'&&n.anchor)
  .sort((a,b)=>b.anchor.t-a.anchor.t)[0]
assert.ok(house,'需要一栋前后开门并与道路关联的建筑')
const startAt=scene.ground.roads.get(house.anchor.path).curve.at(house.anchor.t).point
const back=Math.min(...entrySlabs(house.body).map(s=>s.z-s.depth/2))
const endAt=worldXZ(house,[0,back-3/house.scale[2]])
const {page,browser,snap,errors}=await start(1600,900)
const btn=name=>page.getByRole('button',{name,exact:true}).first()
const click=name=>btn(name).click({timeout:30000})
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:120000})
const take=async (label,name)=>{
  const [dl]=await Promise.all([page.waitForEvent('download',{timeout:240000}),click(label)])
  const path=join(reports,name)
  await dl.saveAs(path)
  return readFile(path)
}
try{
  await page.goto(base);await ready()
  await page.locator('input[aria-label="打开工程"]').setInputFiles(source)
  await page.locator('[data-review]').waitFor({timeout:90000});await ready()
  assert.ok(await btn('保存工程 Ctrl+S').isDisabled())
  await click('确认写入')
  await page.locator('[data-review]').waitFor({state:'hidden'});await ready()
  await click('试走')
  const map=await page.getByLabel('通行俯视图').boundingBox()
  for(const [x,z] of [startAt,endAt]){
    await page.mouse.click(map.x+map.width*(.5+x/world.terrain.span),map.y+map.height*(.5+z/world.terrain.span))
    await page.waitForTimeout(350)
  }
  const path=JSON.parse(await take('下载测量 JSON','passage.json'))
  assert.ok(path.forward&&path.reverse)
  for(const d of [path.forward,path.reverse])assert.ok(d.walk.maxError<=.01)
  await snap('passage')
  await click('导出')
  const files=unzipSync(await take('跨引擎场景包','exchange.zip'))
  const doc=readExchange(JSON.parse(strFromU8(files['manifest.json'])))
  assert.deepEqual(JSON.parse(strFromU8(files['world.json'])),world)
  assert.deepEqual(JSON.parse(strFromU8(files['navigation.json'])),path.data)
  assert.equal(doc.markers.length,2)
  assert.deepEqual(doc.obstacles,JSON.parse(JSON.stringify(scene.obstacles)))
  assert.deepEqual(errors,[])
  const door=opening(house.body)
  const result={source,world:doc.id,id:house.id,nodes:doc.nodes.length,meshes:doc.meshes.length,
    obstacles:doc.obstacles.length,markers:doc.markers,steps:path.forward.points.length,
    clearWidth:door.clear*house.scale[0],headroom:door.clearance*house.scale[1],errors}
  await writeFile(join(reports,'receipt.json'),JSON.stringify(result,null,2))
  console.log('ZAOJING_ENTRANCE',result)
}catch(e){await snap('failure');throw e}
finally{await browser.close()}
