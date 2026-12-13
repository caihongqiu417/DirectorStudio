import {chromium} from 'playwright-core'
import {join} from 'node:path'
import {mkdir} from 'node:fs/promises'
const out=join(process.env.USERPROFILE,'Documents','ZaojingReview','SurfacePlay-1213')
await mkdir(out,{recursive:true})
Object.assign(process.env,{TEMP:out,TMP:out})
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking','--no-first-run']})
const page=await browser.newPage({viewport:{width:1380,height:860},deviceScaleFactor:1,acceptDownloads:true})
page.setDefaultTimeout(60000)
page.on('pageerror',e=>console.log(e.stack))
page.on('console',msg=>console.log(msg.type(),msg.text().slice(0,1000)))
page.on('requestfailed',r=>console.log(r.url().slice(0,200),r.failure()?.errorText))
const snap=async name=>{
  await page.waitForTimeout(330)
  console.log(name,await page.locator('#note').innerText())
  await page.screenshot({path:join(out,name+'.jpg'),quality:92})
}
const ready=()=>page.locator('body[data-ready=true]').waitFor()
const click=async id=>{await page.locator('#'+id).click();await ready()}
try{
 await page.goto('http://127.0.0.1:48234/')
 await ready()
 console.log(await page.evaluate(()=>{const gl=document.querySelector('canvas').getContext('webgl2');return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}))
 await snap('empty')
 await click('house');await snap('house')
 await click('ok');await snap('front')
 await click('top');await snap('roof')
 await page.locator('[data-tool=trim]').click()
 await page.mouse.move(310,560);await page.mouse.down();await page.mouse.move(740,560,{steps:8});await page.mouse.up()
 await snap('roof-painted')
 await click('front');await snap('front2')
 await click('back');await snap('back')
}finally{await snap('last');await browser.close()}
