import {chromium} from 'playwright-core'
import { mkdir,writeFile,mkdtemp,rm } from 'node:fs/promises'
import { dirname,join,resolve } from 'node:path'
import { once } from 'node:events'
import {out,previewServer} from './serve.mjs'
const root=join(out,'browser-temp')
await mkdir(root,{recursive:true})
process.env.TMP=root;process.env.TEMP=root;process.env.TMPDIR=root
const server=previewServer()
server.listen(0,'127.0.0.1')
await once(server,'listening')
const profile=await mkdtemp(join(root,'profile-'))
let browser
try{
  browser=await chromium.launchPersistentContext(profile,{channel:'chrome',headless:true,args:['--disable-gpu','--no-first-run']})
  const page=await browser.newPage()
  const errors=[];page.on('pageerror',e=>errors.push(String(e)))
  await page.goto('http://127.0.0.1:'+server.address().port+'/checks')
  await page.waitForFunction(()=>!document.getElementById('play').disabled)
  const runs=[]
  for(const [fps,clip] of [['24','original'],['30','original'],['60','original'],['30','late'],['30','masked'],['30','accepted']]){
    await page.locator('#fps').selectOption(fps)
    await page.locator('#clip').selectOption(clip)
    await page.getByRole('button',{name:'播放完整段'}).focus()
    await page.keyboard.press('Enter')
    await page.waitForFunction(()=>window.reviewResult?.clip===document.getElementById('clip').value &&
      window.reviewResult.fps===+document.getElementById('fps').value && !document.getElementById('play').disabled,{},{timeout:15000})
    const result=await page.evaluate(()=>window.reviewResult)
    result.actualFrameUpdatesPerSecond=result.rendered/3
    result.checks={complete:result.missing===0,submitWithin100ms:result.requestToSubmitMs<=100,
      firstFrameWithin250ms:result.arrivals[0]?.[1]<=250,clockWithinOneFrame:result.maxClockDriftMs<=1000/result.fps}
    runs.push(result)
  }
  const version=await page.evaluate(()=>navigator.userAgent)
  await writeFile(join(out,'browser.json'),JSON.stringify({version,errors,runs},null,2))
  console.table(runs.map(({fps,clip,missing,rendered,requestToSubmitMs})=>({fps,clip,missing,rendered,requestToSubmitMs})))
  if(errors.length||runs.some(r=>!r.rendered))throw Error('playback failed')
} finally {
  await browser?.close();server.close()
  if(dirname(resolve(profile))===resolve(root))await rm(profile,{force:true,recursive:true})
}
