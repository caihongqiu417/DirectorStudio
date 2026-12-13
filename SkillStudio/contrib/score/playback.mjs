import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
const dir=join(homedir(),'Documents','SkillStudioDev','contrib','score')
const names=['after-fixed','before-play','after-play','after-reverse','moved-fixed','moved-play','moved-reverse']
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu','--disable-accelerated-video-decode']})
try{
  const page=await browser.newPage()
  const stats=[]
  for(const name of names){
    const file=join(dir,name+'.mp4')
    const probe=JSON.parse(execFileSync('ffprobe',['-loglevel','error','-of','json','-show_streams',file],{encoding:'utf8'}))
    const {nb_frames,r_frame_rate,duration}=probe.streams[0]
    assert.equal(nb_frames,'120')
    assert.equal(r_frame_rate,'30/1')
    const data=readFileSync(file).toString('base64')
    const result=await page.evaluate(async data=>{
      const v=document.createElement('video')
      v.muted=true
      document.body.replaceChildren(v)
      v.src='data:video/mp4;base64,'+data
      v.playbackRate=1
      let samples=0
      const sample=()=>{
        samples++
        if(!v.ended)v.requestVideoFrameCallback(sample)
      }
      v.requestVideoFrameCallback(sample)
      const end=new Promise(resolve=>v.onended=resolve)
      const t=performance.now()
      await v.play()
      await end
      const q=v.getVideoPlaybackQuality()
      return {elapsed:performance.now()-t,samples,dropped:q.droppedVideoFrames,total:q.totalVideoFrames}
    },data)
    console.log({name,...result})
    stats.push({name,duration,nb_frames,r_frame_rate,...result})
    execFileSync('ffmpeg',['-y','-loglevel','error','-i',file,'-vf',
       "select='eq(n,0)+eq(n,12)+eq(n,21)+eq(n,29)+eq(n,34)+eq(n,37)+eq(n,46)+eq(n,55)+eq(n,56)+eq(n,62)+eq(n,70)+eq(n,71)+eq(n,78)+eq(n,90)+eq(n,119)',scale=288:162,tile=3x5",'-frames:v','1',join(dir,name+'.png')])
  }
  writeFileSync(join(dir,'playback.json'),JSON.stringify(stats,null,2))
}finally{await browser.close()}
