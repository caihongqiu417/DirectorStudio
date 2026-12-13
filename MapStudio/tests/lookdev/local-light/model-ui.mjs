import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { serve } from './serve.mjs'

// Run only after coordination with the existing local llama.cpp queue.
const out=resolve(process.argv[2]),profile=await mkdtemp(join(out,'model-ui-'))
process.env.TMP=process.env.TEMP=process.env.TMPDIR=out
const {server,url}=await serve()
let ctx
const records=[]
try{
  ctx=await chromium.launchPersistentContext(profile,{executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless:true,viewport:{width:1184,height:780},downloadsPath:out,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking']})
  const page=ctx.pages()[0]
  page.setDefaultTimeout(180000)
  await page.goto(url);await page.waitForFunction(()=>window.localStudy)
  const status=await page.evaluate(async()=>await fetch('/api/status').then(r=>r.json()))
  assert.equal(status.local,true)
  await page.evaluate(()=>{window.localStudy.studio.viewport.paused=true})
  await page.locator('input[type=file]').setInputFiles(join(out,'dock-input.zaojing'))
  await page.waitForFunction(()=>!document.querySelector('#ll-prompt').disabled)
  await page.getByRole('combobox',{name:'工程机位'}).selectOption({label:'收发台交班'})
  await page.locator('#ll-provider').selectOption('model')
  for(const text of ['把收发台调亮，稍微偏冷','把收发台的亮度提高 +0.45 EV，调成冷光']){
    await page.locator('#ll-prompt').fill(text)
    const started=performance.now()
    const resp=page.waitForResponse(r=>r.url().endsWith('/api/chat'))
    await page.locator('[data-action=plan]').click()
    const body=await (await resp).json()
    const wall=performance.now()-started
    await page.waitForFunction(()=>!document.querySelector('#ll-prompt').disabled)
    const item={text,model:body.model??status.model,plan:body.plan,clickToObservedResponseSeconds:wall/1000,totalSeconds:(performance.now()-started)/1000,
      status:await page.locator('#ll-status').innerText(),feedback:await page.locator('#ll-metrics').innerText()}
    item.staged=await page.evaluate(()=>!!window.localStudy.studio.session.preview)
    records.push(item);console.log(JSON.stringify(item))
    if(item.staged){
      await page.screenshot({path:join(out,'dock-model-preview.png')})
      const increasing=body.plan?.brightness==='raise'&&body.plan?.stops>0
      if(!increasing||body.plan?.temperature!=='cool'){
        await page.locator('[data-action=discard]').click()
        await page.waitForFunction(()=>!document.querySelector('#ll-prompt').disabled)
        continue
      }
      await page.locator('[data-action=approve]').click()
      const download=page.waitForEvent('download')
      await page.locator('[data-action=save]').click()
      await (await download).saveAs(join(out,'dock-model-lit.zaojing'))
      break
    }
  }
}finally{
  await writeFile(join(out,'model-ui.json'),JSON.stringify(records,null,2))
  await ctx?.close();server.close();server.closeAllConnections()
}
