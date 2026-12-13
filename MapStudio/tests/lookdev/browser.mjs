import {chromium} from 'playwright-core'
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {cpus} from 'node:os'
import {serve} from './serve.mjs'
export const output=process.env.LOOK_OUT
if(!output)throw Error('请先将 LOOK_OUT 指向文档盘的独立新目录')
await mkdir(output,{recursive:true})
process.env.TMP=process.env.TEMP=process.env.TMPDIR=output
export const save=(name,obj)=>writeFile(join(output,name),JSON.stringify(obj,null,2))
export async function run(entry,width,height,probe){
  const {server,url}=await serve(entry)
  const errors=[]
  const profile=await mkdtemp(join(output,'profile-'))
  let context
  try{
    context=await chromium.launchPersistentContext(profile,{
      executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
      headless:true,viewport:{width,height},deviceScaleFactor:1,acceptDownloads:true,downloadsPath:output,
      args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-first-run',
        '--disable-background-networking','--disable-background-timer-throttling','--disable-renderer-backgrounding']
    })
    const page=context.pages()[0]
    page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)})
    page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text().slice(0,1800))}})
    page.setDefaultTimeout(180000)
    await page.goto(url)
    await page.waitForFunction(()=>!!window.lab)
    const device=await page.evaluate(()=>{
      const gl=window.lab.v.gl.getContext()
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      return {gl:gl.getParameter(gl.VERSION),renderer:gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)}
    })
    console.log(device)
    await save('device.json',{...device,cpu:cpus()[0].model,width,height,chrome:context.browser().version()})
    if(!device.renderer.includes('SwiftShader'))throw Error('没有选中软件光栅器')
    await probe(page)
    if(errors.length)throw Error(errors.join('\n'))
  }finally{
    await context?.close()
    server.close()
    server.closeAllConnections()
    await save('errors.json',errors)
  }
}
