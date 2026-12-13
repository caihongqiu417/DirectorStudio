/** A player opens the exterior they previously saved and furnishes the interior.
 * Test-only projection from the measured metre coordinates to browser pixels. */
import {base} from './driver.mjs'
import {browser,page,save,btn,click,shot,decide,preview,hide,ready,errors,file,log,video,finish,startFilm,capture,open,read} from './flora-tools.mjs'
import {compile,worldXZ,landing,bounds,horizontal} from '../dist/sdk/index.js'
import {PerspectiveCamera,Vector3} from 'three'
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const src=process.argv[2]
async function main(){
  const baseWorld=await read(src)
  const site=compile(baseWorld),house=site.objects.find(n=>n.body.kind==='building')
  if(video)await startFilm('play')
  await page.goto(base);await ready();await open(src)
  await shot('00-outside')
  let first=baseWorld
  if(process.env.LEVEL==='1'){
    await click('我的物件')
    await page.getByPlaceholder('查找场景对象').fill('茶桌')
    await page.locator('.leafTitle').filter({hasText:'茶桌'}).first().click()
    await click('整平脚下')
    await preview()
    await shot('01-pad')
    await decide(false)
    assert.deepEqual(await save('before-pad'),first)
    await click('整平脚下');await decide()
    first=await save('leveled')
    assert.equal(first.nodes.length,baseWorld.nodes.length+1)
    const newPatch=first.nodes.find(n=>n.body.kind==='patch'&&n.body.mode==='level')
    assert.ok(newPatch)
    log.patch=newPatch
  }
  await hide();await click('我的物件')
  await page.getByPlaceholder('查找场景对象').fill(house.name)
  await page.locator('.leafTitle').filter({hasText:house.name}).first().click()
  await click('看屋里');await shot('02-inside')
  await click('环境设置');await click('视角');await click('调节机位')
  async function vector(label){
    const v=[]
    for(const k of 'XYZ')v.push(Number(await page.getByLabel(label+k,{exact:true}).inputValue()))
    return v
  }
  const eye=await vector('镜头位置 · m'),target=await vector('注视点 · m')
  const fov=Number(await page.getByLabel('视场角值',{exact:true}).inputValue())
  log.view={eye,target,fov}
  await hide()
  await click('素材库');await click('我的搭配');await ready()
  await page.getByLabel('搜索我的搭配').fill('桌上的灯')
  await click('试放 桌上的灯');await ready()
  await click('右转 90 度')
  const rect=await page.getByLabel('三维视口').boundingBox()
  const cam=new PerspectiveCamera(fov,rect.width/rect.height,.05,300)
  cam.position.fromArray(eye);cam.lookAt(...target);cam.updateMatrixWorld()
  const p=worldXZ(house,[-house.body.width*.28,-house.body.depth*.065])
  const floor=house.position[1]+landing*house.scale[1]
  const q=new Vector3(p[0],floor,p[1]).project(cam)
  log.point={p,floor,ndc:q.toArray()}
  const x=rect.x+rect.width*(1+q.x)*.5,y=rect.y+rect.height*(1-q.y)*.5
  assert.ok(Math.abs(q.x)<1&&Math.abs(q.y)<1)
  await page.mouse.move(x,y,{steps:9})
  await shot('03-aim')
  await page.mouse.click(x,y)
  await preview()
  await shot('04-desk')
  await click('对照原版');await shot('05-compare')
  await click('返回预览');await decide()
  const world=await save('shop')
  const original=new Set(first.nodes.map(n=>n.id))
  assert.deepEqual(world.nodes.filter(n=>original.has(n.id)),first.nodes)
  const props=compile(world).objects.filter(n=>!original.has(n.id))
  const desk=props.find(n=>n.name==='办公桌')
  assert.ok(desk)
  assert.ok(Math.abs(desk.position[1]-floor)<1e-6)
  const center=bounds(props.filter(n=>!n.rest).map(n=>horizontal(n.position))).center
  assert.ok(Math.hypot(center[0]-p[0],center[1]-p[1])<.06)
  assert.ok(props.some(n=>n.rest===desk.id))
  log.desk=desk.position
  await page.keyboard.press('Escape');await hide()
  const [a,b,c]=desk.position
  await capture('06-writing',[[a+1.65,b+1.48,c+1.7],[a,b+1,c],46])
  await capture('07-room',[[.5,b+1.5,3.65],[-1,b+1,-1],68])
  await capture('08-yard',[[2.95,1.84,12.35],[1.5,1.06,10],50])
  await page.reload();await ready()
  assert.deepEqual(await save('reloaded'),world)
  log.result={nodes:world.nodes.length,assets:world.assets.length}
  assert.deepEqual(errors,[])
  log.pass=true
}
try{await main()}catch(e){
  log.error=String(e).slice(0,850)
  await page.screenshot({path:file('failure.jpg')})
  throw e
}finally{
  await finish().catch(e=>{log.videoError=e.message})
  await writeFile(file('trace.json'),JSON.stringify(log,null,2),{flag:'wx'})
  await browser.close()
}
