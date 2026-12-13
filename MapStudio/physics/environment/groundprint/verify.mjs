import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const dir=fileURLToPath(new URL('.',import.meta.url)),out=process.env.GROUNDPRINT_OUTPUT
if(!out)throw Error('Set GROUNDPRINT_OUTPUT')
await mkdir(out,{recursive:true})
const {outputFiles}=await build({entryPoints:[join(dir,'review.mjs')],bundle:true,write:false,platform:'browser',format:'iife'})
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--disable-background-networking']})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',err=>{errors.push(String(err));console.error(err)})
  page.on('console',msg=>{if(msg.type()==='error'){errors.push(msg.text());console.error(msg.text())}})
  await page.route('**/*',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'})
    if(/^\/data\/textures\/[a-z-]+\.jpg$/.test(path))
      return route.fulfill({contentType:'image/jpeg',body:await readFile(resolve(dir,'../../..',path.slice(1)))})
    return route.fulfill({body:''})
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({content:outputFiles[0].text})
  const device=await page.evaluate(()=>window.device)
  console.log(device)
  const results=[]
  let count=0
  for(const [i,material] of ['snow','sand','mud','soil'].entries()){
    const world=await page.evaluate(([m,r])=>window.prepare(m,r),[material,i%2===1])
    await writeFile(join(out,material+'.json'),JSON.stringify(world,null,2))
    for(let j=0;j<64;j++){
      const jpg=await page.evaluate(f=>window.frame(f),j)
      await writeFile(join(out,'frame-'+String(count++).padStart(4,'0')+'.jpg'),Buffer.from(jpg,'base64'))
    }
    const report=await page.evaluate(()=>window.report())
    console.log(report)
    assert.ok(report.restored&&report.min<0&&report.max>0&&Math.abs(report.observed-report.expected)<.002)
    results.push(report)
  }
  assert.deepEqual(errors,[])
  await writeFile(join(out,'metrics.json'),JSON.stringify({device,results,errors},null,2))
  execFileSync('ffmpeg',['-v','error','-y','-framerate','24','-i','frame-%04d.jpg','-frames:v',String(count),
    '-c:v','libx264','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart','groundprint.mp4'],{cwd:out})
}finally{await browser.close()}
