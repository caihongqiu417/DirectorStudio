import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'

export async function record({page,take,save,log}){
  const spec={road:'road_south',near:[.56,33],speed:2.7,fps:24,count:264}
  const track=await page.evaluate(s=>window.capture.track(s),spec)
  await page.evaluate(()=>window.capture.profile())
  const started=performance.now(),durations=[]
  const report=()=>writeFile(join(save,'track.json'),JSON.stringify({
    spec,track,ms:durations,elapsedSec:(performance.now()-started)/1000,shadow:'cached',samples:1
  }))
  await report()
  for(const [i,frame] of track.entries()){
    const before=performance.now()
    await take('f'+String(i).padStart(4,'0'),frame.view,frame.seconds)
    durations.push(performance.now()-before)
    if((i+1)%24===0)await report()
  }
  await report()
  execFileSync('ffmpeg',['-nostdin','-y','-loglevel','error','-framerate',String(spec.fps),'-i',join(save,'f%04d.jpg'),
    '-vf','scale=960:540:flags=lanczos:in_range=full:out_range=tv,format=yuv420p','-c:v','libx264','-threads','4','-preset','medium','-crf','16','-movflags','+faststart',join(save,'play.mp4')],{stdio:'inherit'})
  log('已输出漫游',track.length)
}
