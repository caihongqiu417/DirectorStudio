import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {execFileSync} from 'node:child_process'
const out=join(homedir(),'Documents','SkillStudioDev','contrib','movement')
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage()
 page.on('pageerror',console.error)
 await page.goto('http://127.0.0.1:49165')
 await page.waitForFunction(()=>window.travelDemo)
 await page.click('#preview');await page.click('#accept')
 for(const [name,view] of [['before',0],['full',0],['effect',1],['reverse',2],['swap',0]]){
   if(name==='full'){
     await page.fill('#range','3.9');await page.click('#preview');await page.click('#accept')
     const dl=page.waitForEvent('download');await page.click('#save')
     const file=join(out,'travel.skillproject')
     await (await dl).saveAs(file);await page.locator('#open').setInputFiles(file)
     await page.waitForFunction(()=>window.travelDemo.project().skills[0].range===3.9)
   }
   if(name==='swap'){await page.click('#swap');await page.click('#accept')}
   const dir=join(out,name);await mkdir(dir,{recursive:true})
   for(let f=0;f<=75;f++){
     const png=await page.evaluate(([f,v])=>window.travelDemo.draw(f,v),[f,view])
     await writeFile(join(dir,String(f).padStart(3,'0')+'.png'),Buffer.from(png.split(',')[1],'base64'))
   }
   execFileSync('ffmpeg',['-loglevel','error','-y','-framerate','30','-i',join(dir,'%03d.png'),'-pix_fmt','yuv420p',join(out,name+'.mp4')])
   console.log(name)
 }
}finally{await browser.close()}
