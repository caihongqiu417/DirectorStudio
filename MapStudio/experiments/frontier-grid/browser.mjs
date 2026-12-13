import {chromium} from 'playwright-core'
import {join} from 'node:path'
import {writeFile} from 'node:fs/promises'
import {bundle,out,start,base} from './serve.mjs'
export async function run(fn){
 await bundle()
 const server=await start(),browser=await chromium.launch({
  executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless:true,downloadsPath:join(out,'tmp'),
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-compositing','--no-first-run','--disable-background-networking']
 })
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
 const errors=[]
 const snap=async name=>{await page.screenshot({path:join(out,name+'.jpg'),quality:95});console.log(name)}
 page.on('worker',w=>console.log('worker',w.url().slice(0,80)))
 page.on('pageerror',e=>{errors.push(e.stack);console.error(e)})
 page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.log(m.text().slice(0,280))}})
 page.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url().slice(0,120))})
 const button=name=>page.getByRole('button',{name,exact:true}).first().click({timeout:90000})
 const save=async(name,action)=>{const [dl]=await Promise.all([page.waitForEvent('download',{timeout:210000}),action()]);await dl.saveAs(join(out,name+'.zaojing'))}
 try{
  await fn({page,snap,errors,button,save})
  if(errors.length)throw Error(errors.join('\n').slice(-500))
 }catch(e){
  console.log((await page.locator('body').innerText()).slice(-900));await snap('failure');throw e
 }finally{await browser.close();server.close()}
}
export async function common({page,snap,button,save,errors},source,name='public'){
 const ready=()=>page.locator('[data-ready=true]').waitFor({timeout:150000})
 await page.goto(base);await ready()
 console.log('公共工作台已就绪')
 await page.locator('input[accept*=".zaojing"]').first().setInputFiles(join(out,source+'.zaojing'))
 await page.locator('[data-review]').waitFor({timeout:100000});await ready()
 await snap(name+'-preview')
 await button('确认写入')
 await page.locator('[data-review]').waitFor({state:'detached',timeout:100000});await ready()
 console.log('start save',Date.now());await save(name+'-saved',()=>button('保存工程 Ctrl+S'))
 console.log('end save',Date.now());await page.keyboard.press('Tab');await page.waitForTimeout(1800)
 await snap(name)
 await writeFile(join(out,name+'.json'),JSON.stringify({errors,source,version:page.context().browser().version(),renderer:await page.evaluate(()=>{
  const g=document.querySelector('canvas').getContext('webgl2');return g?.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
 })},null,2))
}
