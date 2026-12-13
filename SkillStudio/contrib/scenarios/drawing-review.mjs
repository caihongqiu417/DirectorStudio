import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { inkChains } from './drawing-demos.mjs'
import { download, draw, ellipse, phrases } from './drawing-inputs.mjs'

const base = join(homedir(),'Documents','SkillStudioDev','contrib','scenarios','drawing-review')
await mkdir(base,{recursive:true})
const out = await mkdtemp(join(base,'take-'))
console.log(out)
const origin = process.env.SCENARIOS_WORKBENCH ?? 'http://127.0.0.1:48937'
assert.equal(new URL(origin).hostname,'127.0.0.1')
const hash = data => createHash('sha256').update(data).digest('hex')
const assets = await fetch(origin+'/main.js').then(async r => { assert.ok(r.ok); return r.bytes() })
const report = { origin,bundleSha256:hash(assets),node:process.version,phrases,tests:{} }
const browser = await chromium.launch({channel:'chrome',headless:true,downloadsPath:out,
  args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling']})

async function withPage(id, test) {
  if(process.argv.length>2&&!process.argv.slice(2).includes(id))return
  console.log(id)
  const page = await browser.newPage({viewport:{width:1200,height:800},deviceScaleFactor:1,acceptDownloads:true})
  page.setDefaultTimeout(16000)
  page.on('dialog',dialog => dialog.accept())
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  try {
    report.tests[id] = await test(page)
  } catch(e) {
    report.tests[id] = {error:e.message}
    await page.screenshot({path:join(out,id+'-error.png'),timeout:4000}).catch(()=>{})
    process.exitCode=1
    console.error(id,e.message)
  } finally {
    if(errors.length){report.tests[id].pageErrors=errors;process.exitCode=1}
    await page.close()
    await writeFile(join(out,'results.json'),JSON.stringify(report,null,2))
  }
}

const button = (page,name) => page.getByRole('button',{name,exact:true})
const state = page => page.evaluate(()=>window.review.state().data.project)
const snapshot = (page,name) => page.screenshot({path:join(out,name+'.png')})
async function openWorkbench(page) {
  // Use the real local parameter resolver. Prevent this test from starting a model.
  await page.route('**/api/design',route=>route.continue({postData:JSON.stringify({...route.request().postDataJSON(),offline:true})}))
  await page.goto(origin+'/?review&pro')
  await page.waitForFunction(()=>window.review?.state().ready,null,{timeout:90000})
  await button(page,'AI 与精修').click()
}
async function prompt(page,text) {
  await page.getByLabel('技能描述').fill(text)
  await page.getByLabel('技能描述').press('Enter')
  await page.waitForFunction(()=>!document.querySelector('[aria-label="停止生成"]'))
  const pause=button(page,'暂停')
  if(await pause.isVisible())await pause.click()
  return {project:await state(page),alerts:await page.getByRole('alert').allTextContents(),
    pending:await button(page,'采用').isVisible()}
}
async function canvasFrame(page,id,frame) {
  const {image,frame:data} = await page.evaluate(n=>window.review.sample(n),frame)
  await writeFile(join(out,id+'-f'+frame+'.jpg'),Buffer.from(image.split(',')[1],'base64'))
  return {frame,airborne:data.motion?.filter(a=>a.pos.y>0.01).map(a=>a.target)??[],
    contacts:data.contacts.map(c=>c.target)}
}
async function openProject(page,path) {
  await page.locator('input[type=file][accept*="skillproject"]').setInputFiles(path)
  const expected=JSON.parse(await readFile(path,'utf8'))
  await page.waitForFunction(p=>window.review.state().ready &&
    window.review.state().data.project.skills[0]?.release===p.skills[0].release &&
    window.review.state().data.project.skills[0]?.area===p.skills[0].area &&
    window.review.state().data.project.skills[0]?.id===p.skills[0].id,expected)
  assert.deepEqual(await state(page),expected)
}
async function fullInput(page,which) {
  await openWorkbench(page)
  const blank=await state(page)
  assert.equal(blank.skills.length,0)
  const canvas=await page.getByLabel('三维试验场').boundingBox()
  const [actorX,actorY]=await page.evaluate(id=>window.review.project(id),blank.actors[0].id)
  const centerX = Math.max(canvas.x+95,Math.min(canvas.x+canvas.width-95,actorX))
  const centerY = Math.min(canvas.y+canvas.height*0.55,actorY+(which==='A'?38:0))
  const path=ellipse(centerX,centerY,76,which==='A'?24:34)
  await draw(page,path)
  const afterPen=await state(page)
  const onlyPen={skills:afterPen.skills.length,pending:await button(page,'采用').isVisible(),
    actorEdits:afterPen.actors.filter((a,i)=>JSON.stringify(a)!==JSON.stringify(blank.actors[i])).map(a=>a.id)}
  await snapshot(page,which+'-main-pen')
  const first=await prompt(page,which==='A'?phrases.field:phrases.spin)
  await snapshot(page,which+'-main-text')
  if(first.project.skills.length)await canvasFrame(page,which+'-main-text',12)
  const firstSkill=first.project.skills[0]
  const matching=which==='A'?firstSkill?.showRange===true &&
    Object.values(first.project.graph?.behaviors??{}).some(b=>b.kind==='launch'):
    firstSkill?.prop==='blade' && firstSkill.spin>0
  if(first.pending)await button(page,'采用').click()
  const baseline=await state(page)
  await draw(page,ellipse(centerX,centerY,38,15))
  const redraw=await state(page)
  const next=await prompt(page,which==='A'?phrases.shorter:phrases.faster)
  const revisions=[next]
  if(which==='B'){
    if(next.pending)await button(page,'采用').click()
    // Without a spinning blade, picking it has no observable target in this frame.
    if(!matching)revisions.push(await prompt(page,phrases.sword))
  }
  await snapshot(page,which+'-main-last')
  const last=revisions.at(-1)
  if(last.pending)await button(page,'放弃').click()
  const lastBase=await state(page)
  const saved=join(out,which+'-main-saved.skillproject')
  await download(page,button(page,'保存'),saved)
  assert.deepEqual(JSON.parse(await readFile(saved,'utf8')),lastBase)
  if(lastBase.skills.length)await openProject(page,saved)
  if (!matching) process.exitCode=1
  return {path,onlyPen,matchingInitial:!!matching,first,baseline,redraw,revisions,lastBase,
    saveReopen:lastBase.skills.length>0,swordPick:which==='B'&&!matching?'no spinning blade to pick':undefined}
}

try {
  await withPage('full-A',p=>fullInput(p,'A'))
  await withPage('full-B',p=>fullInput(p,'B'))
  await withPage('ink-chains',p=>inkChains(p,out))
  if(report.tests['ink-chains']?.fasterByText===false)process.exitCode=1
  if(report.tests['ink-chains']&&!report.tests['ink-chains'].error)await withPage('full-render-control',async page=>{
    await openWorkbench(page)
    await page.locator('input[type=file][accept*="skillproject"]').setInputFiles(join(out,'B-long.gesture.json'))
    await page.waitForFunction(()=>window.review.state().data.project.skills.length||document.querySelector('[role=alert]'))
    const directOpen={skills:(await state(page)).skills.length,alerts:await page.getByRole('alert').allTextContents()}
    await openProject(page,join(out,'A-project-only.skillproject'))
    const before=await canvasFrame(page,'A-project-only',12)
    const peak=await canvasFrame(page,'A-project-only',32)
    const sameAirborne=JSON.stringify(peak.airborne)==='[2]'
    if(!directOpen.skills||!sameAirborne)process.exitCode=1
    return {directOpen,before,peak,inkPeak:[2],sameAirborne}
  })
} finally {
  await browser.close()
  console.log(join(out,'results.json'))
}
