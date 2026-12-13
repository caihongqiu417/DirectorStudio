// Player-input review of two existing surfaces. No SDK edits or injected project state.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {PerspectiveCamera, Vector3} from 'three'

const directory = join(homedir(), 'Documents', 'SkillStudioDev', 'contrib', 'catalog', 'drawing-review', new Date().toISOString().replace(/[:.]/g, '-'))
await mkdir(directory, {recursive: true})
const browser = await chromium.launch({channel:'chrome', headless:true, args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']})
const page = await browser.newPage({viewport:{width:1320,height:800}, acceptDownloads:true})
page.setDefaultTimeout(10000)
const log = {bundles:{}, field:{}, prop:{}, workbench:{}}
const sayA = '蓄力的时候就亮这块，蓄完让里面的人飞一点'
const sayB = '我想这么转'
const capture = name => page.screenshot({path:join(directory,name+'.png')})
const note = () => page.locator('#note').innerText()
const select = (id, value) => page.locator('#'+id).selectOption(value)
const click = id => page.locator('#'+id).click()
const type = message => page.locator('#words').fill(message)
const readLayers = async name => {
  const event = page.waitForEvent('download')
  await click('download')
  const path = join(directory,name+'.contours.json')
  await (await event).saveAs(path)
  return JSON.parse(await readFile(path,'utf8')).layers
}
const adopt = async name => {await click('confirm'); return readLayers(name)}
const seek = async frame => {
  await page.locator('#clock').fill(String(frame))
  assert.equal(await page.locator('#time').innerText(),frame+' 帧')
}
const heights = async () => [...(await page.locator('#castStatus').innerText()).matchAll(/↑\s*([\d.]+)/gu)].map(m=>Number(m[1]))
const ellipse = (cx,cz,rx,rz,steps=26) => Array.from({length:steps+1}, (_,i) => {
  const angle = 2*Math.PI*i/steps
  return [cx+rx*Math.cos(angle),cz+rz*Math.sin(angle)]
})
async function trace(points) {
  await page.mouse.move(...points[0])
  await page.mouse.down()
  for (const p of points.slice(1)) await page.mouse.move(...p)
  await page.mouse.up()
}
async function bundle(name,url) {
  const response = await page.request.get(url)
  assert.equal(response.status(),200)
  log.bundles[name]=createHash('sha256').update(await response.body()).digest('hex')
}

// Original connected sword silhouette, equivalent to a single submitted sketch.
async function makeSketch() {
  const url = await page.evaluate(() => {
    const c=document.createElement('canvas');c.width=240;c.height=100
    const g=c.getContext('2d')
    g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height)
    const outline=[[18,46],[52,46],[54,22],[63,22],[64,39],[183,42],[219,50],[183,58],[64,61],[63,78],[54,78],[52,54],[18,54]]
    g.beginPath();g.moveTo(...outline[0]);for (const point of outline.slice(1)) g.lineTo(...point)
    g.closePath();g.strokeStyle='#242424';g.lineWidth=3;g.stroke()
    return c.toDataURL('image/png')
  })
  const path=join(directory,'original-sword.png')
  await writeFile(path,Buffer.from(url.split(',')[1],'base64'))
  return path
}

async function independent(sketch) {
  const base=process.env.BRUSH_URL || 'http://127.0.0.1:49164'
  await page.goto(base+'/draw')
  await page.waitForFunction(()=>document.querySelector('#castStatus')?.textContent.includes('演员 3'))
  await bundle('independent',base+'/draw.js')
  const camera=new PerspectiveCamera(38,800/480,.08,50)
  camera.position.set(0,5.6,5.9);camera.lookAt(0,.5,0);camera.updateMatrixWorld()
  const box=await page.locator('#ink').boundingBox()
  function project(x,y,z) {
    const p=new Vector3(x,y,z).project(camera)
    return [box.x+(p.x+1)*box.width/2,box.y+(1-p.y)*box.height/2]
  }
  const groundStroke = points => trace(points.map(([x,z])=>project(x,.024,z)))
  const propStroke = (points,rotation) => trace(points.map(([x,z])=>{
    const v=new Vector3(x,0,z).applyAxisAngle(new Vector3(0,1,0),rotation)
    return project(-1.65+v.x,1.085,v.z)
  }))
  await seek(10);await type(sayA)
  await groundStroke(ellipse(1.12,0,1.54,1.0))
  assert.match(await note(),/预览/)
  const [wide]=await adopt('a-wide')
  await capture('a-wide-charge-f10')
  await seek(42);log.field.wideF42=await heights()
  assert.ok(log.field.wideF42[1]>0 && log.field.wideF42[2]>0)
  await capture('a-wide-lift-f42')

  await seek(10);await select('tool','pick')
  await groundStroke(ellipse(1.25,.72,.15,.11))
  log.field.selection=await note()
  assert.equal(await page.locator('#object').inputValue(),wide.id)
  assert.match(log.field.selection,/已选中/)
  await select('tool','reshape')
  // No text for this edit.
  await groundStroke(ellipse(.4,.35,.72,.61))
  const [small]=await adopt('a-small')
  assert.deepEqual({...small,outline:wide.outline},wide)
  assert.notDeepEqual(small.outline,wide.outline)
  await capture('a-small-charge-f10')
  await seek(42);log.field.smallF42=await heights()
  assert.ok(log.field.smallF42[1]>0 && log.field.smallF42[2]===0)
  await capture('a-small-lift-f42')
  await type('蓄力太久了');await click('applyWords')
  const [fast]=await adopt('a-shorter-wait')
  assert.ok(fast.wait<small.wait)
  assert.deepEqual({...fast,wait:small.wait},small)
  await seek(Math.round(fast.wait*30)+6);log.field.fastLift=await heights()
  assert.deepEqual(log.field.fastLift.map(h=>h>0),[false,true,false])
  log.field.wait=[small.wait,fast.wait]

  await seek(0);await type(sayB)
  await page.locator('#sketch').setInputFiles(sketch)
  await page.waitForFunction(()=>document.querySelector('#object')?.selectedOptions[0]?.textContent.includes('旋转道具'))
  const first=await adopt('b-original')
  const initial=first[1]
  assert.equal(initial.kind,'prop')
  assert.deepEqual(first[0],fast)
  await type('想要速度更快');await click('applyWords')
  log.prop.speedPhrase=await note()
  // Record the actual reply first. Use the existing speed field if words did not yield a change.
  if (await page.locator('#confirm').isDisabled()) {
    await type('');await page.locator('#spin').fill((initial.spin+1.2).toFixed(1));await click('applyParams')
    log.prop.speedVia='参数'
  } else log.prop.speedVia='文字'
  const baseline=await adopt('b-speed')
  const sword=baseline[1],frame=8,rotation=sword.spin*frame/30
  assert.ok(sword.spin>initial.spin)
  await seek(frame);await capture('b-speed-f08')
  await select('tool','pick')
  const minX=Math.min(...sword.outline.map(p=>p[0])),maxX=Math.max(...sword.outline.map(p=>p[0]))
  const interior=minX+(maxX-minX)*.65
  await propStroke(ellipse(interior,0,.12,.08),rotation)
  log.prop.selection=await note()
  assert.match(log.prop.selection,/已选中/)
  assert.equal(await page.locator('#object').inputValue(),sword.id)
  const longer=async ()=>{
    await select('tool','reshape');await type('这把再大点')
    // Redraw the entire silhouette at the current pose, preserving the grip.
    const shape=[[.3,-.08],[.55,-.08],[.55,-.3],[.64,-.3],[.65,-.13],[maxX+.18,-.09],[maxX+.6,0],[maxX+.18,.09],[.65,.13],[.64,.3],[.55,.3],[.55,.08],[.3,.08],[.3,-.08]]
    await propStroke(shape,rotation)
    assert.match(await note(),/预览/)
  }
  await longer();await capture('b-long-preview-f08');await click('revert')
  assert.deepEqual(await readLayers('b-cancel'),baseline)
  await longer()
  const after=await adopt('b-long')
  assert.deepEqual(after[0],fast)
  assert.deepEqual({...after[1],outline:sword.outline},sword)
  const newMax=Math.max(...after[1].outline.map(p=>p[0]))
  assert.ok(newMax>maxX+.3)
  log.prop.dimensions={maxX:[maxX,newMax],spin:[initial.spin,sword.spin,after[1].spin],radius:after[1].radius,objectCount:after.length}
  await page.reload()
  await page.waitForFunction(()=>document.querySelector('#castStatus')?.textContent.includes('演员 3'))
  await page.locator('#upload').setInputFiles(join(directory,'b-long.contours.json'))
  await page.waitForFunction(()=>document.querySelector('#note')?.textContent.includes('重新打开'))
  assert.deepEqual(await readLayers('b-reopened'),after)
  await select('object',sword.id);await seek(frame);await capture('b-reopened-f08')
}

async function workbench(sketch) {
  const base=process.env.WORKBENCH_URL || 'http://127.0.0.1:48937'
  await bundle('workbench',base+'/main.js')
  // Exercise the existing offline request path without starting shared model services.
  await page.route('**/api/design',route=>route.continue({postData:JSON.stringify({...route.request().postDataJSON(),offline:true})}))
  await page.goto(base+'/?graph&review')
  await page.waitForFunction(()=>window.review?.state().ready)
  const stage=page.locator('canvas').first()
  const box=await stage.boundingBox()
  const before=await page.evaluate(()=>window.review.state().data.project)
  assert.equal(before.skills.length,0)
  await trace(ellipse(box.x+box.width*.55,box.y+box.height*.76,55,19))
  const after=await page.evaluate(()=>window.review.state().data.project)
  log.workbench.circle={newSkillCount:after.skills.length,projectChanged:JSON.stringify(after)!==JSON.stringify(before)}
  log.workbench.startControls=await page.getByRole('button').allTextContents()
  await capture('main-drawn-ground')
  await page.getByLabel('蓝图描述').fill(sayA)
  await page.getByLabel('蓝图描述').press('Enter')
  await page.waitForFunction(()=>!!document.querySelector('[role=alert]')||window.review.state().data.project.skills.length>0)
  log.workbench.charge=await page.evaluate(()=>{const d=window.review.state().data;return {skills:d.project.skills.map(s=>({name:s.name,action:s.action,area:s.area,pattern:s.pattern,showRange:s.showRange})),behaviors:d.project.graph?.behaviors,alert:document.querySelector('[role=alert]')?.textContent}})
  await capture('main-a-preview')
  await page.getByRole('button',{name:'AI 与精修',exact:true}).click()
  await page.locator('input[type=file][accept*="image"]').setInputFiles(sketch)
  await page.getByLabel('指定参考细节').click()
  const dialog=page.getByRole('dialog')
  log.workbench.reference=await dialog.innerText()
  await capture('main-sketch-input')
  await page.getByLabel('关闭参考').click()
  page.once('dialog',question=>question.accept())
  await page.getByLabel('新建空工程').click()
  await page.getByRole('button',{name:'技能蓝图',exact:true}).click()
  await page.waitForFunction(()=>window.review.state().data.project.skills.length===0)
  // Circle beside the caster, then use the player's deictic “这么”. Log the resulting project.
  const caster=await page.evaluate(()=>window.review.project(window.review.state().data.project.actors[0].id))
  await trace(ellipse(caster[0]+68,caster[1]+15,32,22))
  const prompt=page.getByLabel('蓝图描述')
  await prompt.fill(sayB);await prompt.press('Enter')
  await page.waitForFunction(()=>!!document.querySelector('[role=alert]')||window.review.state().data.project.skills.length>0)
  log.workbench.spin=await page.evaluate(()=>{const d=window.review.state().data;return {skills:d.project.skills.map(s=>({name:s.name,prop:s.prop,spin:s.spin,action:s.action,pattern:s.pattern})),alert:document.querySelector('[role=alert]')?.textContent}})
  await capture('main-b-preview')
}

async function openStroke() {
  const base=process.env.GESTURE_URL || 'http://127.0.0.1:49162'
  await page.goto(base+'/ink.html')
  await page.locator('#nodes option').first().waitFor({state:'attached'})
  await bundle('openStroke',base+'/ink.js')
  await select('tool','stroke')
  const box=await page.locator('#ink').boundingBox()
  const pixels=points=>points.map(([x,y])=>[box.x+box.width*x,box.y+box.height*y])
  await page.locator('#tap').check()
  for(const p of pixels([[.31,.66],[.43,.70],[.57,.65],[.68,.68]])) await page.mouse.click(...p)
  await click('finishStroke')
  log.openStroke={preview:await note()}
  assert.ok(await page.locator('#accept').isEnabled(),log.openStroke.preview)
  const id=await page.locator('#nodes').inputValue()
  await click('accept')
  await page.locator('#tap').uncheck();await select('tool','select')
  await trace(pixels(ellipse(.5,.675,.215,.11)))
  log.openStroke.selection=await note()
  assert.match(log.openStroke.selection,/已圈选/)
  await select('tool','reshape')
  await trace(pixels([[.31,.66],[.44,.56],[.56,.54],[.68,.68]]))
  assert.equal(await page.locator('#nodes').inputValue(),id)
  assert.ok(await page.locator('#accept').isEnabled())
  await capture('gesture-open-line-redraw')
}

try {
  const sketch=await makeSketch()
  for(const [name,run] of [['workbench',workbench],['independent',independent],['openStroke',openStroke]]){
    try {await run(sketch)}
    catch(error){log[name+'Failure']=String(error);await capture(name+'-failure');process.exitCode=1}
  }
} finally {
  await writeFile(join(directory,'observed.json'),JSON.stringify(log,null,2))
  console.log(directory,JSON.stringify(log,null,2))
  await browser.close()
}
