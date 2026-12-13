import {run} from './browser.mjs'
import {out} from './serve.mjs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
await run(async({page,snap,button,save})=>{
 await page.setViewportSize({width:1600,height:1000})
 await page.goto(pathToFileURL(join(out,'editor.html')).href)
 const ready=()=>page.locator('body[data-ready=true]').waitFor()
 const review=()=>page.locator('body[data-ready=true][data-review=true]').waitFor()
 const click=async id=>{await page.locator('#'+id).click();await ready()}
 const open=async name=>{await page.locator('#load').setInputFiles(join(out,name+'.zaojing'));await review();await click('confirm')}
 const log=[]
 const record=async(name,cost)=>{
  const values=await page.locator('#stats b').allTextContents()
  log.push({name,values})
  assert.equal(values[2],String(cost))
  await snap(name)
 }
 const replace=async name=>{
  await button(name)
  await page.locator('[data-cell="212"]').click()
  await review()
 }
 await ready();await open('public-saved')
 await replace('青方控桥')
 await record('21-claimed',22)
 await click('confirm')
 await save('claimed',()=>click('save'))
 await click('reverse');await record('22-owner',16)
 await click('overlay');await click('near');await record('23-flag',16)
 await page.reload();await ready();await open('claimed')
 await record('24-loaded',22)
 await click('square');await review();await click('confirm')
 await record('25-square-claimed',25)
 await click('reverse');await record('26-square-owner',16)
 await replace('赤方控桥');await record('27-square-changed',25)
 await click('cancel')
 await record('28-cancelled',16)
 await writeFile(join(out,'claims.json'),JSON.stringify(log,null,2))
})
