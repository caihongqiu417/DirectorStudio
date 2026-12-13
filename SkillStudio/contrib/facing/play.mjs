import {chromium} from 'playwright-core'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

const out=join(homedir(),'Documents/SkillStudioDev/loadout/facing')
process.env.TEMP=process.env.TMP=out
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu']})
const page=await browser.newPage({viewport:{width:960,height:540}})
await page.setContent('<video muted width="960"></video>')
const results={}
try{
  for(const name of ['snap','late','cross','film','reverse','mirror','miss','compare','compare-slow']){
    const path=join(out,name.replace('-slow','')+'.mp4')
    const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path],{windowsHide:true})).streams[0]
    assert.equal(info.avg_frame_rate,'30/1')
    assert.equal(+info.nb_frames,81)
    const data=(await readFile(path)).toString('base64')
    const rate=name.endsWith('slow')?.5:1
    const attempts=[]
    for(let attempt=0;attempt<3;attempt++){
      const report=await page.evaluate(async ({data,rate})=>{
        const v=document.querySelector('video')
        v.src='data:video/mp4;base64,'+data
        v.playbackRate=rate
        await new Promise((resolve,reject)=>{v.oncanplaythrough=resolve;v.onerror=()=>reject(Error('无法解码'))})
        const end=new Promise(resolve=>v.onended=resolve)
        await v.play()
        const before=performance.now()
        await end
        const q=v.getVideoPlaybackQuality()
        return {rate,seconds:(performance.now()-before)/1000,duration:v.duration,total:q.totalVideoFrames,dropped:q.droppedVideoFrames}
      },{data,rate})
      attempts.push(report)
      if(report.dropped===0)break
    }
    results[name]=attempts
    console.log(name,attempts.at(-1))
    if(rate===1){
      const select=name==='compare'?[5,8,11,14,17,21,44,47]:[0,3,6,9,11,15,18,21,26,33,37,41,44,48,54,58,65,80]
      const filter="select='"+select.map(n=>'eq(n,'+n+')').join('+')+"',"+(name==='compare'?'scale=960:180,tile=1x8':'scale=320:180,tile=3x6')
      execFileSync('ffmpeg',['-v','error','-y','-i',path,'-vf',filter,'-frames:v','1','-q:v','3',join(out,name+'-sheet.jpg')],{windowsHide:true})
    }
  }
}finally{
  await writeFile(join(out,'play.json'),JSON.stringify(results,null,2))
  await browser.close()
}
