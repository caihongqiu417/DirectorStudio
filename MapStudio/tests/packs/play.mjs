// Play the exported files at 1x locally and sample the decoded video, not the source JPEGs.
import {chromium} from 'playwright-core'
import {existsSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const dir=resolve(process.argv[2])
const executablePath=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu','--disable-accelerated-video-decode']})
const results=[]
try{
  const page=await browser.newPage()
  for(const name of ['edit','market','yard']){
    await page.goto(pathToFileURL(join(dir,name+'.mp4')).href)
    const metrics=await page.evaluate(async name=>{
      const v=document.querySelector('video')
      v.pause()
      v.muted=true
      v.currentTime=0
      v.playbackRate=1
      const grid=document.createElement('canvas'),cell=400
      const h=Math.round(cell*v.videoHeight/v.videoWidth)
      grid.width=4*cell
      grid.height=3*h
      const ctx=grid.getContext('2d')
      const t=performance.now()
      let i=0
      const before=v.getVideoPlaybackQuality()
      await new Promise((ok,no)=>{
        v.onerror=()=>no(Error('Playback failure'))
        v.onended=ok
        function sample(){
          if(v.currentTime>=(i+.3)*v.duration/12&&i<12){
            ctx.drawImage(v,(i%4)*cell,Math.floor(i/4)*h,cell,h)
            i++
          }
          if(!v.ended)requestAnimationFrame(sample)
        }
        v.play().then(sample,no)
      })
      const q=v.getVideoPlaybackQuality()
      const metrics={name,duration:v.duration,wall:(performance.now()-t)/1000,rate:v.playbackRate,
        decoded:q.totalVideoFrames-before.totalVideoFrames,dropped:q.droppedVideoFrames-before.droppedVideoFrames}
      document.body.replaceChildren(grid)
      return metrics
    },name)
    assert.ok(metrics.decoded>0)
    await page.locator('canvas').screenshot({path:join(dir,name+'-playback.jpg'),quality:94})
    results.push(metrics)
    console.log(metrics)
  }
  writeFileSync(join(dir,'playback.json'),JSON.stringify(results,null,2))
}finally{await browser.close()}
