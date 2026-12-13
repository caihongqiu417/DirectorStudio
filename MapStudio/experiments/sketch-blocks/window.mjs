import {chromium} from 'playwright-core'
import {join,resolve} from 'node:path'
import {mkdirSync} from 'node:fs'
import {serve} from './serve.mjs'

const smoke=process.argv.includes('--smoke')
const root=resolve(process.env.MAP_DIST,'..')
const downloads=join(root,'downloads')
mkdirSync(downloads,{recursive:true})
const server=await serve(true)
let browser
try{
  console.log('草图搭建',server.url,'副本目录',downloads)
  browser=await chromium.launchPersistentContext(join(root,smoke?'smoke-profile':server.route?'roof-window':'browser-window'),{
    executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless:smoke,viewport:null,acceptDownloads:true,downloadsPath:downloads,
    args:['--disable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking','--disable-component-update'],
  })
  const page=browser.pages()[0]??await browser.newPage()
  page.on('download',async d=>{
    const path=join(downloads,'sketch-'+Date.now()+'.zaojing')
    await d.saveAs(path)
    console.log('已保存',path)
  })
  if(server.route)await page.route('**/*',server.route)
  await page.goto(server.url)
  await page.locator('#badge').getByText('已确认').waitFor()
  if(smoke){
    const ready=page.waitForEvent('download')
    await page.locator('#save').click()
    await (await ready).path()
    console.log('入口与保存已通过')
  }else await page.waitForEvent('close',{timeout:0})
}finally{
  await browser?.close()
  server.close()
}
