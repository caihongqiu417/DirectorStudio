import assert from 'node:assert/strict'
import {mkdtemp,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {serve} from './serve.mjs'

// Repeat the indirect request that used to invent a protected object. Run
// against a confirmed, already-lit take so the solver has energy to remove.
const out=resolve(process.argv[2]),profile=await mkdtemp(join(out,'model-ink-'))
process.env.TMP=process.env.TEMP=process.env.TMPDIR=out
const {server,url}=await serve()
let browser
try{
  browser=await chromium.launchPersistentContext(profile,{headless:true,
    executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    viewport:{width:1184,height:780},downloadsPath:out,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking']})
  const page=browser.pages()[0]
  page.setDefaultTimeout(180000)
  await page.goto(url);await page.waitForFunction(()=>window.localStudy)
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#ll-prompt').disabled)
  const upload=async(file)=>{await page.locator('input[type=file]').setInputFiles(file);await ready()}
  const click=async(key)=>{await page.locator('[data-action='+key+']').click();await ready()}
  const head=()=>page.evaluate(()=>window.localStudy.studio.session.world)
  await upload(join(out,'gallery-lit.zaojing'))
  await page.evaluate(()=>{window.localStudy.studio.viewport.paused=true})
  const before=await head()
  await page.getByRole('combobox',{name:'工程机位'}).selectOption({label:before.cameras[0].name})
  await page.locator('#ll-mode').selectOption('brush')
  const box=await page.locator('#ll-canvas').boundingBox()
  const rect=await page.evaluate(()=>window.localStudy.targetRect('figure'))
  const xy=([u,v])=>[box.x+box.width*(rect.left+(rect.right-rect.left)*u),box.y+box.height*(rect.top+(rect.bottom-rect.top)*v)]
  const trace=[[.50,.36],[.56,.48],[.48,.58]].map(xy)
  await page.mouse.move(...trace[0]);await page.mouse.down()
  for(const [x,y] of trace.slice(1))await page.mouse.move(x,y,{steps:5})
  await page.mouse.up()
  const text='让这一笔在画面里退后一些，光色像阴天的天光。'
  await page.locator('#ll-prompt').fill(text);await page.locator('#ll-provider').selectOption('model')
  const response=page.waitForResponse(r=>r.url().endsWith('/api/chat'))
  const started=performance.now()
  await click('plan')
  const reply=await response,request=reply.request().postDataJSON(),{plan,model}=await reply.json()
  const feedback=await page.locator('#ll-metrics').innerText(),status=await page.locator('#ll-status').innerText()
  const proposal=await page.evaluate(()=>window.localStudy.studio.session.preview)
  const record={text,model,plan,requestedFields:request.schema.required,status,feedback,seconds:(performance.now()-started)/1000}
  await writeFile(join(out,'model-ink-result.json'),JSON.stringify(record,null,2))
  assert.deepEqual(request.schema.required,['brightness','stops','temperature'])
  assert.equal(plan.brightness,'lower');assert.equal(plan.temperature,'cool')
  assert.ok(proposal,status);assert.deepEqual(await head(),before)
  assert.match(feedback,/显示亮度 -[\d.]+ EV/);assert.match(feedback,/冷暖变化 -[\d.]+/)
  assert.ok(proposal.diff.modified.length>0)
  assert.deepEqual(proposal.diff.added,[]);assert.deepEqual(proposal.diff.removed,[]);assert.deepEqual(proposal.diff.fields,[])
  for(const id of proposal.diff.modified)assert.equal(before.nodes.find(n=>n.id===id).body.kind,'light')
  await page.screenshot({path:join(out,'model-ink-preview.png')})
  await click('approve')
  const receipt=page.waitForEvent('download');await click('save')
  const saved=join(out,'model-ink-confirmed.zaojing')
  await (await receipt).saveAs(saved);await upload(saved)
  assert.deepEqual(await head(),proposal.world)
  await writeFile(join(out,'model-ink-result.json'),JSON.stringify({...record,modified:proposal.diff.modified,reopened:true},null,2))
  console.log(JSON.stringify(record))
}finally{await browser?.close();server.close();server.closeAllConnections()}
