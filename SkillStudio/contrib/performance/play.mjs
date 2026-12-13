import {chromium} from 'playwright-core'
import {out} from './build.mjs'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu']})
const page=await browser.newPage()
await page.route('http://127.0.0.1:49234/**',async route=>{
  const path=route.request().url().split('/').pop()
  if(!path)return route.fulfill({contentType:'text/html',body:'<video muted></video>'})
  if(!/^[a-z-]+\.mp4$/.test(path))return route.abort()
  const body=await readFile(join(out,path))
  return route.fulfill({contentType:'video/mp4',body})
})
try{
  await page.goto('http://127.0.0.1:49234/')
  for(const name of process.argv.slice(2)){
    const slow=name.endsWith('-slow')
    const result=await page.evaluate(async ({name,slow})=>{
      const video=document.querySelector('video')
      video.src=name.replace('-slow','')+'.mp4'
      const start=performance.now(),marks=[]
      const sheet=document.createElement('canvas')
      const drawing=/^(range-|turn-)/.test(name)
      const rows=name==='timing'?8:name==='timing-before'?2:4
      sheet.width=drawing?1280:7*200;sheet.height=drawing?540:rows*206
      const ctx=sheet.getContext('2d')
      video.playbackRate=slow?.5:1
      let next=0
      function sample(t,m){
        const f=Math.round(30*m.mediaTime)
        marks.push(f)
        if(drawing){
          const picks=name.startsWith('turn-')?[0,11,12,15,21,29,44,58,71,72,80,99]:[0,12,26,32,41,45,50,55,64,69,81,99]
          if(next<picks.length&&f>=picks[next]){
            const x=320*(next%4),y=180*Math.floor(next/4)
            ctx.drawImage(video,x,y,320,180)
            ctx.fillStyle='white';ctx.fillText('F'+f,x+6,y+15);next++
          }
        }else if(next<rows*7&&f>=75*Math.floor(next/7)+[0,9,16,23,29,39,51][next%7]){
          const x=200*(next%7),y=206*Math.floor(next/7)
          const rev=name.startsWith('reverse')||(name==='timing'&&next>=42)
          ctx.drawImage(video,rev?317:0,0,451,464,x,y,200,206)
          ctx.fillStyle='white';ctx.fillText('F'+f%75,x+6,y+15)
          next++
        }
        if(!video.ended)video.requestVideoFrameCallback(sample)
      }
      video.requestVideoFrameCallback(sample)
      await video.play()
      await new Promise(resolve=>video.onended=resolve)
      return {elapsed:(performance.now()-start)/1000,frames:video.getVideoPlaybackQuality().totalVideoFrames,
        dropped:video.getVideoPlaybackQuality().droppedVideoFrames,marks,sheet:sheet.toDataURL('image/jpeg',.92)}
    },{name,slow})
    const {sheet,...stats}=result
    await writeFile(join(out,name+'-sheet.jpg'),Buffer.from(sheet.split(',')[1],'base64'))
    await writeFile(join(out,name+'-play.json'),JSON.stringify(stats))
    console.log(name,stats.elapsed,stats.frames,stats.dropped)
  }
}finally{await browser.close()}
