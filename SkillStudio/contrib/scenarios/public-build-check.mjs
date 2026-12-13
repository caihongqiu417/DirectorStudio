import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { PerspectiveCamera, Vector3 } from 'three'
import { download, draw, ellipse, phrases } from './drawing-inputs.mjs'

// Pin this historical rerun to the build handed to independent acceptance.
const expected='bd32e18f1fc22a4b09d5b26cac0ad9da11d1f0f24379dbf54f02e2cec81be702'
const origin='http://127.0.0.1:48937'
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
async function served(){
  const response=await fetch(origin+'/main.js',{cache:'no-store'})
  assert.ok(response.ok)
  return digest(await response.arrayBuffer().then(b=>new Uint8Array(b)))
}
const before=await served()
assert.equal(before,expected,'公共入口提供的版本已变化')
assert.equal(digest(await readFile('dist/main.js')),before)
const root=join(homedir(),'Documents','SkillStudioDev','contrib','scenarios','public-build')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'0306-'))
console.log(out)
const work=JSON.parse(await readFile('contrib/scenarios/three-lines.gesture.json','utf8'))
const field=work.contours.layers.find(l=>l.kind==='field')
const small=JSON.parse(await readFile('contrib/scenarios/A-short.gesture.json','utf8')).contours.layers[0].outline
const embedded=join(out,'source.skillproject')
await writeFile(embedded,JSON.stringify(work.project))
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:.6})
page.setDefaultTimeout(45000)
const report={origin,before,expected,fieldId:field.id,observations:[],errors:[],modelRequests:0}
page.on('pageerror',e=>report.errors.push(e.message))
page.on('dialog',d=>d.accept())
await page.route('**/api/design',async r=>{report.modelRequests++;await r.abort()})
const button=name=>page.getByRole('button',{name,exact:true})
const current=()=>page.evaluate(()=>window.review.state().data.project)
const waitForTest=async(fn,arg)=>page.waitForFunction(fn,arg,{timeout:60000})
const input=page.getByLabel('蓝图描述',{exact:true})
const upload=file=>page.locator('input[type=file][accept*="skillproject"]').setInputFiles(file)
const surface=page.locator('.studioSketchSurface')
async function paint(loop,text){
  if(!await surface.isVisible())await button('画一画').click()
  await surface.waitFor()
  const rect=await surface.boundingBox()
  const aspect=rect.width/rect.height
  const camera=new PerspectiveCamera(34,aspect,.05,170)
  camera.setViewOffset(rect.width,rect.height,0,rect.height*.051,rect.width,rect.height)
  const center=new Vector3(0,.93,0)
  camera.position.set(0,13.7,4.1).multiplyScalar(Math.max(1,1.69/aspect)).add(center)
  camera.lookAt(center);camera.updateMatrixWorld()
  const px=loop.map(([x,z])=>{
    const p=new Vector3(x,0,z).project(camera)
    return [rect.x+(1+p.x)*rect.width/2,rect.y+(1-p.y)*rect.height/2]
  })
  await draw(page,[...px,px[0]])
  await input.fill(text)
  await button('预览笔迹').click()
  await button('采用').waitFor()
  return current()
}
async function observe(label,p){
  const s=p.skills.find(s=>s.id===field.id)
  const motion=Object.values(p.graph.behaviors).find(b=>b.kind==='launch')
  const frame=Math.round((s.release+motion.duration/2)*p.fps)
  const observed=await page.evaluate(n=>{
    const {frame,image}=window.review.sample(n)
    return {contacts:frame.contacts.map(c=>c.target),raised:frame.motion.filter(m=>m.pos.y>.1).map(m=>m.target),image}
  },frame)
  const {image,...result}=observed
  await writeFile(join(out,label+'.jpg'),Buffer.from(image.split(',')[1],'base64'))
  report.observations.push({label,frame,radius:s.area,zone:s.zone,release:s.release,
    id:s.id,ink:p.ink?.find(k=>k.skillId===s.id)?.strokes[0].points.length,...result})
  return observed.raised
}
try{
  await page.goto(origin+'/?graph&review')
  await waitForTest(()=>window.review?.state().ready)
  // Probe the legacy wrapper separately from the standard file it contains.
  await upload('contrib/scenarios/three-lines.gesture.json')
  await waitForTest(()=>document.querySelector('[role=alert]')||window.review.state().data.project.skills.length)
  report.wrapper={skills:(await current()).skills.length,alerts:await page.getByRole('alert').allTextContents()}
  if(await button('关闭提示').isVisible())await button('关闭提示').click()
  await upload(embedded)
  await waitForTest(id=>window.review.state().ready&&window.review.state().data.skill?.id===id,field.id)
  const original=await current()
  assert.deepEqual(original.skills.map(s=>s.id),work.project.skills.map(s=>s.id))
  await button('俯视').click()
  const wide=await paint(ellipse(1.35,.05,1.52,.76),phrases.field)
  assert.deepEqual(await observe('wide',wide),[2,3])
  const narrow=await paint(small,'')
  assert.deepEqual(await observe('narrow',narrow),[2])
  assert.deepEqual(wide.graph,narrow.graph)
  await input.fill(phrases.shorter);await input.press('Enter')
  await waitForTest(value=>window.review.state().data.skill?.release<value,narrow.skills[0].release)
  const quick=await current()
  const wanted=structuredClone(narrow)
  wanted.skills[0].release=quick.skills[0].release
  assert.deepEqual(quick,wanted)
  assert.deepEqual(quick.skills.slice(1),original.skills.slice(1))
  assert.deepEqual(await observe('short',quick),[2])
  await button('采用').click()
  await button('撤销').click();assert.deepEqual(await current(),original)
  await button('重做').click();assert.deepEqual(await current(),quick)
  const file=join(out,'field.skillproject')
  await download(page,button('保存'),file)
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),quick)
  await button('新建空工程').click()
  await waitForTest(()=>window.review.state().data.project.skills.length===0)
  await upload(file)
  await waitForTest(id=>window.review.state().ready&&window.review.state().data.skill?.id===id,field.id)
  assert.deepEqual(await current(),quick)
  assert.deepEqual(await observe('reopened',quick),[2])
  report.undoRedo=true;report.reopened=true
  assert.equal(report.modelRequests,0);assert.deepEqual(report.errors,[])
} catch(e){
  report.failure=e.message
  process.exitCode=1
} finally {
  report.after=await served()
  await writeFile(join(out,'build.json'),JSON.stringify(report,null,2))
  await browser.close()
  console.log(JSON.stringify(report))
  assert.equal(report.after,before)
}
