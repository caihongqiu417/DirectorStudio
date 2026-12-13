import {chromium} from 'playwright-core'
import {mkdir, access} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
export const reports=process.env.MAP_REPORTS||path.join(tmpdir(),'Zaojing-dev','reports')
await mkdir(reports,{recursive:true})
export const base=process.env.MAP_URL||'http://127.0.0.1:47960'
export async function start(w=1440,h=900,options={}){
  let exe=process.env.ZAOJING_BROWSER
  for(const p of ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'])
    if(!exe&&await access(p).then(()=>true,()=>false))exe=p
  const browser=await chromium.launch({executablePath:exe,headless:true,args:['--enable-gpu','--disable-background-timer-throttling','--ignore-gpu-blocklist','--disable-renderer-backgrounding','--no-first-run']})
  const context=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:1,acceptDownloads:true,...options})
  const page=await context.newPage()
  const errors=[]
  page.on('pageerror',e=>{console.log('PAGE ERROR',e.stack);errors.push(e.message)})
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());console.log(m.type(),m.text().slice(0,1100))})
  page.on('requestfailed',r=>console.log('Failed',r.url().slice(0,100),r.failure()?.errorText))
  const snap=async (name)=>{await page.screenshot({path:path.join(reports,name+'.jpg'),quality:94,animations:'disabled'})}
  return {browser,page,context,snap,errors}
}
