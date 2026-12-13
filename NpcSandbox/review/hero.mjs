// Reproduce costume and face checks through the same preview as the editor.
import {chromium} from 'playwright-core'
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'

const [out,takeFile,frameList]=process.argv.slice(2)
if(!out)throw Error('Usage: node review/hero.mjs OUTPUT_DIR [TAKE.json] [0,10,20,...]')
await mkdir(out,{recursive:true})
const take=JSON.parse((await readFile(takeFile||new URL('../examples/moonlight.take.json',import.meta.url),'utf8')).replace(/^\uFEFF/,''))
take.preview='hero'
const browser=await chromium.launch({channel:process.env.NPC_BROWSER||'chrome',args:['--disable-gpu','--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',err=>{errors.push(err.message);console.error(err.message)})
  page.on('console',msg=>{if(msg.type()==='error'){errors.push(msg.text());console.error(msg.text())}})
  await page.route('**/*',async route=>{
    const path=new URL(route.request().url()).pathname
    if(!/^\/(node_modules\/three|app|sdk|examples)\//.test(path))return route.abort()
    await route.fulfill({path:fileURLToPath(new URL('..'+path,import.meta.url))})
  })
  await page.goto('http://sandbox.test/app/check.html')
  await page.waitForFunction(()=>window.render!==undefined,null,{timeout:120000})
  await page.evaluate(t=>{window.take=t},take)
  const frames=frameList?frameList.split(',').map(Number):take.cues.map(c=>c.frame+Math.floor(.61*c.frames))
  for(const [view,spread] of frameList?[['auto',1]]:[['wide',1],['reverse',1],['auto',1],['auto',1.15]]){
    for(const frame of frames){
      const b64=await page.evaluate(([f,v,s])=>window.render(window.take,f,v,s),[frame,view,spread])
      await writeFile(out+'/'+view+'-'+spread+'-'+frame+'.jpg',Buffer.from(b64,'base64'))
      console.log(view,spread,frame)
    }
  }
  if(errors.length)throw Error(errors.join('\n'))
}finally{
  await browser.close()
}
