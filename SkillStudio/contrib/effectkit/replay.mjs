// 关闭试片渲染器后，只测缓存 MP4 的浏览器原速播放。
import {chromium} from 'playwright-core'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
const dir=join(homedir(),'Documents','SkillStudioDev','contrib','effectkit','ink')
const browser=await chromium.launch({channel:'chrome',args:['--disable-gpu','--disable-background-timer-throttling']})
try{
  const page=await browser.newPage({viewport:{width:350,height:210}}),results=[]
  for(const {name} of JSON.parse(await readFile(join(dir,'review.json'),'utf8'))){
    const url='data:video/mp4;base64,'+await readFile(join(dir,name+'.mp4'),'base64')
    const info=await page.evaluate(async url=>{
      const v=document.createElement('video')
      v.width=320;v.muted=true;v.playbackRate=1
      document.body.replaceChildren(v)
      const ended=new Promise((ok,no)=>{v.onended=ok;v.onerror=()=>no('decode')})
      v.src=url
      if(v.readyState<4)await Promise.race([ended,new Promise(r=>v.oncanplaythrough=r)])
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
      await v.play()
      const start=performance.now()
      await ended
      const {totalVideoFrames,droppedVideoFrames}=v.getVideoPlaybackQuality()
      return {duration:v.duration,elapsed:(performance.now()-start)/1000,totalVideoFrames,droppedVideoFrames}
    },url)
    assert.equal(info.totalVideoFrames,91);results.push({name,...info})
    console.log(name,info.droppedVideoFrames)
  }
  await writeFile(join(dir,'replay.json'),JSON.stringify(results,null,2))
  console.log('dropped total',results.reduce((s,v)=>s+v.droppedVideoFrames,0))
}finally{await browser.close()}
