import {execFileSync} from 'node:child_process'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {review} from './run.mjs'
function render(args,output){
  execFileSync('ffmpeg',['-y','-loglevel','error','-threads','2',...args,'-an','-pix_fmt','yuv420p',
    '-c:v','libx264','-threads','3','-preset','veryfast','-crf','16','-movflags','+faststart',output],{cwd:review,stdio:'inherit'})
}
if(!process.argv.includes('--ui')){
  const run=JSON.parse(await readFile(join(review,'transport.json'),'utf8'))
  render(['-framerate',String(run.rate),'-i','transport/%04d.jpg','-frames:v',String(run.count)],'delivery.mp4')
  console.log('delivery',run.count,run.rate)
}
if(!process.argv.includes('--flight')){
  const capture=JSON.parse(await readFile(join(review,'ui/timing.json'),'utf8'))
  const timeline=capture.map((frame,i)=>{
    const span=i+1===capture.length?.7:capture[i+1].time-frame.time
    return 'file ui/'+frame.file+'\nduration '+Math.max(.001,span)
  })
  await writeFile(join(review,'record.ffconcat'),'ffconcat version 1.0\n'+timeline.join('\n')+'\nfile ui/'+capture.at(-1).file+'\n')
  render(['-f','concat','-safe','1','-i','record.ffconcat','-vf','fps=24,scale=1280:800:flags=lanczos,setsar=1'],'operate.mp4')
  render(['-i','operate.mp4','-i','delivery.mp4','-filter_complex','[1:v]pad=1280:800:0:40:color=0x101a1d[b];[0:v][b]concat=n=2:v=1:a=0[out]','-map','[out]'],'play.mp4')
  console.log('operations',capture.length,capture.at(-1).time-capture[0].time)
}
