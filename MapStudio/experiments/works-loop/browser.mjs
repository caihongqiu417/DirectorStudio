import {chromium} from 'playwright-core'
import {existsSync} from 'node:fs'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {review,url,serve} from './run.mjs'
export async function session(job,full=false){
  const server=await serve(full)
  let browser
  try{
    const executablePath=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
    browser=await chromium.launch({headless:true,executablePath,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking','--disable-background-timer-throttling','--disable-renderer-backgrounding','--no-first-run']})
    const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,acceptDownloads:true})
    const page=await context.newPage()
    await page.addInitScript(()=>document.addEventListener('click',e=>{
      const a=e.target
      if(a instanceof HTMLAnchorElement&&a.download.endsWith('.zaojing'))window.receipt=fetch(a.href).then(r=>r.blob()).then(blob=>new Promise(ok=>{
        const rd=new FileReader();rd.onload=()=>ok(rd.result.split(',')[1]);rd.readAsDataURL(blob)
      }))
    },true))
    const errors=[]
    page.on('pageerror',e=>{console.error(e.stack);errors.push(e.message)})
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());console.log(m.type(),m.text().slice(0,500))})
    page.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url())})
    await page.route(/^https?:/,r=>['blob:','data:'].includes(new URL(r.request().url()).protocol)||new URL(r.request().url()).origin===url?r.continue():r.abort())
    await page.goto(url+'/?test')
    const shot=async name=>page.screenshot({path:join(review,name+'.jpg'),quality:94})
    const picture=async name=>{
      const bytes=await page.evaluate(()=>document.querySelector('canvas').toDataURL('image/jpeg',.96).split(',')[1])
      await writeFile(join(review,name+'.jpg'),Buffer.from(bytes,'base64'))
    }
    try{
      await page.waitForFunction(()=>!!window.stage,null,{timeout:20000})
      console.log(await page.evaluate(()=>{const gl=window.stage.gl.getContext();return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}))
      await job({page,shot,picture,errors})
    }catch(e){await shot('failed');throw e}
  }finally{await browser?.close();server.closeAllConnections();server.close()}
}
