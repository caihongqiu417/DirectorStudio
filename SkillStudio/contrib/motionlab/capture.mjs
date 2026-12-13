import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {out,server} from './preview.mjs'
const browser=await chromium.launch({channel:'chrome',args:['--disable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const p=await browser.newPage();p.on('pageerror',console.error);await p.goto('http://127.0.0.1:49163')
 await p.getByText('预览四段表演',{exact:true}).click();await p.getByText('采用',{exact:true}).click()
 const file=join(out,'motionlab.skillproject');await writeFile(file,JSON.stringify(await p.evaluate(()=>window.review.save()),null,2))
 await p.locator('input').setInputFiles(file);await p.getByText('采用',{exact:true}).click()
 for(const view of process.argv.slice(2)){
 const ff=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','30','-i','pipe:0','-c:v','libx264','-pix_fmt','yuv420p',join(out,view+'.mp4')],{stdio:['pipe','inherit','inherit']})
 const finished=once(ff,'close')
 for(let f=0;f<196;f++){
 const data=await p.evaluate(([f,v])=>{window.review.draw(f,v);return document.querySelector('canvas').toDataURL('image/jpeg',.92).split(',')[1]},[f,view])
 if(!ff.stdin.write(Buffer.from(data,'base64')))await once(ff.stdin,'drain')
 }
 ff.stdin.end();if((await finished)[0])throw Error('编码失败');console.log(view)
 }
}finally{await browser.close();server.close()}
