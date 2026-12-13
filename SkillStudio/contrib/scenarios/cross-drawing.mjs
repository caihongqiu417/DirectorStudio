import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { Session } from '../../sdk/document.ts'
import { readWork } from '../gesture/ink-author.ts'
import { download, draw, ellipse, phrases } from './drawing-inputs.mjs'

const root=join(homedir(),'Documents','SkillStudioDev','contrib')
const base=join(root,'scenarios','drawing-review')
await mkdir(base,{recursive:true})
const out=await mkdtemp(join(base,'cross-'))
console.log(out)
const host=process.env.SCENARIOS_WORKBENCH??'http://127.0.0.1:48937'
assert.equal(new URL(host).hostname,'127.0.0.1')
const json=async path=>JSON.parse(await readFile(path,'utf8'))
const write=async(name,data)=>{const path=join(out,name);await writeFile(path,JSON.stringify(data,null,2));return path}
const sources=['gesture/ink/field.gesture.json','brush/redraw/B2-long-tip.contours.json','intent/B-fast.skillproject']
// Explicit fixture import. Use gesture placement, intent timing/radius and
// brush local-space vertices. Bind both representations to one skill ID.
let combined,sourceBrushId
if(process.argv.includes('--fixture'))combined=readWork(await json('contrib/scenarios/three-lines.gesture.json'))
else{
  const [fieldWork,brush,intent]=await Promise.all(sources.map(s=>json(join(root,s))))
  const prop=brush.layers.find(l=>l.kind==='prop'),s=intent.skills.find(s=>s.prop==='blade'&&s.spin)
  assert.ok(prop&&s)
  sourceBrushId=prop.id
  const linked={...prop,id:s.id,spin:s.spin*2*Math.PI,radius:s.area}
  combined=readWork({...fieldWork,project:{...fieldWork.project,skills:[...fieldWork.project.skills,s]},
    contours:{...fieldWork.contours,layers:[...fieldWork.contours.layers,linked]}})
}
const layer=combined.contours.layers.find(l=>l.kind==='prop')
const spin=combined.project.skills.find(s=>s.id===layer.id)
const input=await write('three-lines.gesture.json',combined)
const field=combined.contours.layers.find(l=>l.kind==='field')
const report={sources,sourceBrushId,fieldId:field.id,bladeId:spin.id,
  initial:{turnsPerSecond:spin.spin,radiansPerSecond:layer.spin,radius:layer.radius},sha256:{}}
const browser=await chromium.launch({channel:'chrome',headless:true,downloadsPath:out,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const page=await browser.newPage({viewport:{width:1200,height:840},acceptDownloads:true})
page.setDefaultTimeout(16000)
page.on('dialog',dialog=>dialog.accept())
const frame=(id,n)=>page.locator(id).evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input'))},String(n))
const snapshot=async(id,name)=>page.locator(id).screenshot({path:join(out,name+'.png')})
const hashImage=async id=>createHash('sha256').update(await page.locator(id).evaluate(c=>c.toDataURL())).digest('hex')
const save=async(selector,name)=>{const file=join(out,name);await download(page,page.locator(selector),file);return json(file)}
const pick=async(selector,id)=>page.locator(selector).selectOption(id)
const openInk=async(file,id)=>{
  await page.goto('http://127.0.0.1:49162/ink.html')
  await page.waitForFunction(()=>document.querySelector('#frameNo').textContent.includes('fps'))
  await page.locator('#open').setInputFiles(file);await pick('#nodes',id)
}
const checkDifference=(baseline,result,id,field)=>{
  const expected=structuredClone(baseline)
  expected.skills.find(s=>s.id===id)[field]=result.skills.find(s=>s.id===id)[field]
  assert.notDeepEqual(expected,baseline);assert.deepEqual(result,expected)
}
try {
  for(const [key,url] of Object.entries({workbench:host+'/main.js',gesture:'http://127.0.0.1:49162/ink.js',intent:'http://127.0.0.1:49161/preview.js'})){
    const r=await fetch(url);assert.ok(r.ok)
    report.sha256[key]=createHash('sha256').update(await r.bytes()).digest('hex')
  }
  await openInk(input,field.id);await frame('#frame',20)
  assert.match(await page.locator('#affected').innerText(),/全部着地/)
  await page.locator('#words').fill(phrases.shorter);await page.locator('#applyWords').click()
  assert.equal(await page.locator('#affected').innerText(),'离地 · 2')
  await page.locator('#accept').click()
  const accepted=await save('#save','three-lines-short.gesture.json')
  checkDifference(combined.project,accepted.project,field.id,'release')
  const expected=structuredClone(combined.contours)
  expected.layers.find(l=>l.id===field.id).wait=accepted.project.skills.find(s=>s.id===field.id).release
  assert.deepEqual(accepted.contours,expected)
  report.charge={wait:[field.wait,expected.layers.find(l=>l.id===field.id).wait],frame:20,raised:[2]}
  await snapshot('#right','combined-A-short')
  await page.evaluate(()=>document.activeElement?.blur())
  await page.keyboard.press('Control+z')
  const afterUndo=await save('#save','gesture-after-ctrl-z.gesture.json')
  report.gestureUndo=JSON.stringify(afterUndo)===JSON.stringify(combined)
  report.waitAfterCtrlZ=afterUndo.contours.layers.find(l=>l.id===field.id).wait
  const projectFile=await write('combined.skillproject',accepted.project)
  await page.goto('http://127.0.0.1:49161/')
  await page.locator('#open').setInputFiles(projectFile)
  await pick('#nodes',spin.id)
  const pose=()=>page.locator('#stage').evaluate(c=>JSON.parse(c.dataset.pose))
  const propose=async words=>{
    await page.locator('#text').fill(words);await page.locator('#apply').click()
    assert.ok(await page.locator('#accept').isEnabled(),await page.locator('#note').innerText())
  }
  await frame('#scrub',21);await propose(phrases.faster);await page.locator('#accept').click()
  const faster=await save('#save','combined-fast.skillproject')
  checkDifference(accepted.project,faster,spin.id,'spin')
  const s=faster.skills.find(s=>s.id===spin.id)
  const f=await (async()=>{
    for(let f=16;f<=44;f++){
      await frame('#scrub',f)
      const b=(await pose()).blades.find(b=>b.nodeId===spin.id)
      if(b && Math.hypot(b.tip.x-b.grip.x,b.tip.y-b.grip.y)>35)return f
    }
    throw Error('无法取得当前帧可见的剑柄和剑尖')
  })()
  const blade=(await pose()).blades.find(b=>b.nodeId===spin.id)
  async function lengthen(){
    const box=await page.locator('#stage').boundingBox()
    const pix=([x,y])=>[box.x+x*box.width/900,box.y+y*box.height/410]
    const dx=blade.tip.x-blade.grip.x,dy=blade.tip.y-blade.grip.y
    await draw(page,ellipse(blade.grip.x+dx*.55,blade.grip.y+dy*.55,22,18).map(pix))
    await draw(page,[[blade.grip.x,blade.grip.y],[blade.grip.x+.7*dx,blade.grip.y+.7*dy],
      [blade.grip.x+1.42*dx,blade.grip.y+1.42*dy]].map(pix))
    await propose(phrases.sword)
  }
  await snapshot('#stage','intent-before');await lengthen();await snapshot('#stage','intent-after')
  const b=(await pose()).blades.find(b=>b.nodeId===spin.id)
  assert.ok(b && Math.hypot(b.tip.x-b.grip.x,b.tip.y-b.grip.y)>1.3*Math.hypot(blade.tip.x-blade.grip.x,blade.tip.y-blade.grip.y))
  await page.locator('#cancel').click()
  assert.deepEqual(await save('#save','intent-cancel.skillproject'),faster)
  await frame('#scrub',f);await lengthen();await page.locator('#accept').click()
  const larger=await save('#save','combined-long.skillproject')
  checkDifference(faster,larger,spin.id,'propScale')
  await page.locator('#open').setInputFiles(join(out,'combined-long.skillproject'));await pick('#nodes',spin.id)
  assert.deepEqual(await save('#save','intent-reopened.skillproject'),larger)
  report.intent={frame:f,spin:[spin.spin,s.spin],scale:[spin.propScale,larger.skills.find(k=>k.id===spin.id).propScale],
    radius:s.area,cancel:true,reopen:true}
  const history=new Session(accepted.project)
  for(const p of [faster,larger]){history.propose(p);history.accept()}
  history.undo();assert.deepEqual(history.accepted,faster)
  history.undo();assert.deepEqual(history.accepted,accepted.project)
  history.redo();history.redo();assert.deepEqual(history.accepted,larger)
  report.projectUndoRedo=true
  const finalFile=await write('combined-after-intent.gesture.json',readWork({...accepted,project:larger}))
  await openInk(join(out,'three-lines-short.gesture.json'),spin.id);await frame('#frame',f)
  const before=await hashImage('#right');await snapshot('#right','gesture-before-intent')
  await openInk(finalFile,spin.id);await frame('#frame',f)
  const after=await hashImage('#right');await snapshot('#right','gesture-after-intent')
  report.crossPreview={frame:f,before,after,changed:before!==after}
  await page.goto(host+'/?pro&review')
  await page.waitForFunction(()=>window.review?.state().ready,null,{timeout:90000})
  async function loadWorkbench(file){
    await page.locator('input[type=file][accept*="skillproject"]').setInputFiles(file)
    await page.waitForFunction(()=>window.review.state().data.project.skills.length||document.querySelector('[role=alert]'))
    return {skills:(await page.evaluate(()=>window.review.state().data.project.skills.length)),alerts:await page.getByRole('alert').allTextContents()}
  }
  report.hostInk=await loadWorkbench(finalFile)
  await page.reload();await page.waitForFunction(()=>window.review?.state().ready)
  report.hostProject=await loadWorkbench(join(out,'combined-long.skillproject'))
  if(!report.gestureUndo||!report.crossPreview.changed||!report.hostInk.skills)process.exitCode=1
} finally {
  await write('cross-results.json',report)
  console.log(join(out,'cross-results.json'))
  await browser.close()
}
