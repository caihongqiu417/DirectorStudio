import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
const out=join(homedir(),'Documents/SkillStudioDev/contrib/intent')
const {films}=JSON.parse(readFileSync(join(out,'review.json'),'utf8'))
assert.ok(films.length)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu']})
try{
  const page=await browser.newPage()
  const audit=[]
  for(const f of films){
    const playback=await page.evaluate(async base64=>{
      const video=document.createElement('video');video.muted=true
      video.src=URL.createObjectURL(new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'video/mp4'}))
      document.body.replaceChildren(video)
      const ended=new Promise((resolve,reject)=>{video.onended=resolve;video.onerror=reject})
      await video.play();await ended
      const q=video.getVideoPlaybackQuality()
      const result={duration:video.duration,playbackRate:video.playbackRate,frames:q.totalVideoFrames,dropped:q.droppedVideoFrames}
      URL.revokeObjectURL(video.src);return result
    },readFileSync(join(out,f.name+'.mp4')).toString('base64'))
    assert.equal(playback.playbackRate,1);assert.equal(playback.frames,f.frames)
    audit.push({...f,...playback})
  }
  writeFileSync(join(out,'playback.json'),JSON.stringify(audit,null,2));console.log(audit)
}finally{await browser.close()}
