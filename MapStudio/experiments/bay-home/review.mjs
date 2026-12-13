import {chromium} from 'playwright-core'
import {join,dirname} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'
const out=dirname(process.env.MAP_DIST),url='http://127.0.0.1:48241/'
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--disable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking',
    '--disable-breakpad','--disable-component-update','--disable-sync','--no-first-run','--disk-cache-dir='+join(out,'cache')]})
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true,deviceScaleFactor:process.argv[2]==='public'?.625:1})
await page.route('**/*',r=>/^(blob:|data:)/.test(r.request().url())||r.request().url().startsWith(url)?r.continue():r.abort())
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)})
page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text().slice(0,460),m.location())}})
page.setDefaultTimeout(180000)
const mode=process.argv[2]||'proof'
try{
  if(mode==='ui')await (await import('./click.mjs')).trial(page,url,out)
  else if(mode==='public')await (await import('./public.mjs')).check(page,url,out)
  else {
  const folder=join(out,mode)
  mkdirSync(folder,{recursive:true})
  const draw=async(filename,...args)=>{
    const t=Date.now()
    const bytes=await page.evaluate(a=>window.review(...a),args)
    writeFileSync(join(folder,filename+'.jpg'),Buffer.from(bytes,'base64'))
    console.log(filename,Date.now()-t)
  }
  await page.goto(url+'bay.html?review')
  await page.waitForSelector('body[data-ready=yes]')
  const size=Number(process.env.WIDTH||960)
  if(mode==='walk-frames'){
    await (await import('./stroll.mjs')).stroll(out,folder,draw,size)
  }else {
  let source='scene'
  for(const i of (process.env.SHOTS||'0,1,2,3,4,5,6,7,8,9').split(',').map(Number))
    {await draw('day'+i,source,i,size);source=null}
  await draw('dusk0','drafts/dusk',0,size)
  await draw('dusk1',null,1,size)
  if(mode==='gallery'){
    for(const [i,label] of ['00-empty','01-shore','02-lane','03-house','04-garden'].entries())
      await draw('step'+i,'drafts/'+label,0,size)
    await draw('clay','scene',0,size,null,0,'block')
    await draw('detail','scene',2,size)
    await draw('emptyTable','drafts/04-garden',2,size)
  }
  }
  }
}finally{
  writeFileSync(join(out,mode+'-errors.json'),JSON.stringify(errors))
  await browser.close()
}
