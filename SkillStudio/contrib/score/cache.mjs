// 先解完整段所有帧，再用本机时钟原速回放。即使晚到也不跳过作品帧。
import {chromium} from 'playwright-core'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {writeFileSync,existsSync} from 'node:fs'
const dir=join(homedir(),'Documents','SkillStudioDev','contrib','score')
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu','--disable-background-timer-throttling']})
const results=[]
try{
  const page=await browser.newPage()
  const compare=process.argv[2]==='readings'
  const list=compare?['flow-fixed','flow-single','flow-stack','flow-miss-stack','cut-stack','hold-fixed','hold-single','hold-stack','hold-miss-stack']:
    ['after-fixed','before-play','after-play','after-reverse','moved-fixed','moved-play','moved-reverse','double-echo']
  for(const name of list){
    if(compare)execFileSync('ffmpeg',['-y','-loglevel','error','-i',join(dir,name+'.mp4'),'-vf',
      "select='eq(n,0)+eq(n,10)+eq(n,15)+eq(n,29)+eq(n,30)+eq(n,44)+eq(n,45)+eq(n,52)+eq(n,60)+eq(n,67)+eq(n,75)+eq(n,83)+eq(n,96)+eq(n,119)',scale=272:153,tile=4x4",'-frames:v','1',join(dir,name+'.png')])
    const half=name==='double-echo'
    if(half&&!existsSync(join(dir,name+'.mp4')))continue
    const strip=execFileSync('ffmpeg',['-loglevel','error','-i',join(dir,name+'.mp4'),'-vf','scale=448:252,tile=10x12','-frames:v','1','-f','image2pipe','-vcodec','png','-'],{maxBuffer:32*1024*1024})
    const stats=await page.evaluate(async ({data,half})=>{
      const image=new Image()
      image.src='data:image/png;base64,'+data
      await image.decode()
      const canvas=document.createElement('canvas')
      canvas.width=448;canvas.height=252
      document.body.replaceChildren(canvas)
      const ctx=canvas.getContext('2d')
      const first=half?53:0,last=half?72:119,cycles=half?2:1,step=1000/(half?15:30)
      ctx.drawImage(image,0,0,448,252,0,0,448,252)
      await new Promise(resolve=>setTimeout(resolve,200))
      const start=performance.now()
      let worst=0,n=0
      for(let loop=0;loop<cycles;loop++)for(let frame=first;frame<=last;frame++){
        const due=start+n*step
        await new Promise(resolve=>setTimeout(resolve,Math.max(0,due-performance.now())))
        worst=Math.max(worst,performance.now()-due)
        ctx.drawImage(image,frame%10*448,Math.floor(frame/10)*252,448,252,0,0,448,252)
        n++
      }
      await new Promise(resolve=>setTimeout(resolve,Math.max(0,start+n*step-performance.now())))
      return {n,first,last,step,worst,elapsed:performance.now()-start}
    },{data:strip.toString('base64'),half})
    results.push({name,...stats})
    console.log(name,stats)
  }
  writeFileSync(join(dir,compare?'readings.json':'cache.json'),JSON.stringify(results,null,2))
}finally{await browser.close()}
