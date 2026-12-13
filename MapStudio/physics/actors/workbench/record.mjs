// Render the actual two-panel editor one work frame at a time. Timing is
// assigned during encoding to avoid measuring screenshot latency as motion.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync} from 'node:fs'
import {dirname} from 'node:path'

export async function record(page,filename){
  mkdirSync(dirname(filename),{recursive:true})
  const clip=await page.evaluate(()=>{
    const data=JSON.parse(document.querySelector('#examples').textContent)
    const {fps,raw}=data[Number(document.querySelector('#preset').value)]
    return {fps,frames:raw.length}
  })
  const encoder=spawn('ffmpeg',['-nostdin','-v','error','-y','-f','image2pipe','-vcodec','mjpeg',
    '-framerate',String(clip.fps),'-threads','1','-i','-','-an','-c:v','libx264','-threads','1',
    '-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',filename],
    {windowsHide:true,stdio:['pipe','ignore','inherit']})
  const finished=once(encoder,'exit')
  try{
    for(let i=0;i<clip.frames;i++){
      await page.locator('#seek').evaluate((n,tick)=>{
        n.value=tick
        n.dispatchEvent(new Event('input',{bubbles:true}))
      },i)
      const jpeg=await page.screenshot({type:'jpeg',quality:94})
      if(!encoder.stdin.write(jpeg))await once(encoder.stdin,'drain')
    }
  }finally{encoder.stdin.end()}
  const [code]=await finished
  if(code!==0)throw Error('Recording failed '+code)
}
