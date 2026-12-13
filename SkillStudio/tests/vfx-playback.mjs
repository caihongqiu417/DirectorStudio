// node tests/vfx-playback.mjs <vfx-continuity 输出目录>
// 重放成片而非快速遍历截图。记录解码丢帧，供审片时区分作品缺帧与机器实时性能。
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {chromium} from 'playwright-core'

const dir=resolve(process.argv[2])
const review=await readFile(join(dir,'report.json'),'utf8').then(s=>JSON.parse(s).review,async error=>{
  if(error.code!=='ENOENT')throw error
  const {movies,n}=JSON.parse(await readFile(join(dir,'review.json'),'utf8'))
  return Object.fromEntries(Object.keys(movies).map(k=>[k,{fps:30,end:n}]))
})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11']})
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}})
  const results=[]
  for(const [camera,{fps,end}] of Object.entries(review)){
    const source=await readFile(join(dir,camera+'.mp4'),'base64')
    const result=await page.evaluate(async src=>{
      const video=document.createElement('video')
      video.muted=true
      video.preload='auto'
      video.playbackRate=1
      video.src='data:video/mp4;base64,'+src
      document.body.replaceChildren(video)
      const done=new Promise((resolve,reject)=>{
        video.onended=resolve
        video.onerror=()=>reject(Error(video.error?.message||'录像解码失败'))
      })
      if(video.readyState<4)await Promise.race([done,new Promise(ok=>video.oncanplaythrough=ok)])
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      await video.play()
      const clock=performance.now()
      await done
      const elapsed=(performance.now()-clock)/1000
      const {totalVideoFrames,droppedVideoFrames}=video.getVideoPlaybackQuality()
      return {duration:video.duration,elapsed,playbackRate:video.playbackRate,totalVideoFrames,droppedVideoFrames}
    },source)
    const row={camera,fps,frames:end+1,...result}
    console.log(row)
    results.push(row)
    assert.equal(result.totalVideoFrames,row.frames)
    assert.ok(Math.abs(result.duration-row.frames/fps)<1/fps)
    assert.ok(Math.abs(result.elapsed-result.duration)<.35)
  }
  await writeFile(join(dir,'playback.json'),JSON.stringify(results,null,2))
}finally{await browser.close()}
