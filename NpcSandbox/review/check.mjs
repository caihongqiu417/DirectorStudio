import {chromium} from 'playwright-core'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
export async function browser(extra=[]){
  const b=await chromium.launch({channel:process.env.NPC_BROWSER||'chrome',headless:true,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--enable-unsafe-swiftshader',...extra]})
  const p=await b.newPage({viewport:{width:1440,height:980}})
  p.setDefaultTimeout(120000)
  p.on('pageerror',e=>console.log('page error',e.message))
  p.on('console',c=>{if(['warning','error'].includes(c.type()))console.log(c.text().slice(0,180))})
  return {b,p}
}
if(process.argv[1]?.endsWith('check.mjs')){
  const {b,p}=await browser()
  try{
    const take=JSON.parse(readFileSync('examples/letter.take.json'))
    const dir='review/tmp'
    mkdirSync(dir,{recursive:true})
    await p.goto('http://127.0.0.1:47972/app/check.html')
    await p.waitForFunction(()=>window.render)
    for(const [i,c] of take.cues.entries()){
      const bytes=await p.evaluate(([take,frame])=>window.render(take,frame,'auto',1),[take,c.frame+18])
      writeFileSync(dir+'/shot'+i+'.jpg',Buffer.from(bytes,'base64'))
    }
  }finally{await b.close()}
}
