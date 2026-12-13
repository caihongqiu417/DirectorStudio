import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
// Hold the latest frame at each output time. CDP sends no frames while
// idle, and a fixed-duration concat per input can accumulate timing error.
const dir=join(process.env.LANDFORM_DIR,process.argv[2])
const {stamps}=JSON.parse(readFileSync(join(dir,'trace.json')))
const fps=25,seconds=stamps.at(-1).t-stamps[0].t
let current=0
const lines=[],times=[]
for(let i=0;i<Math.ceil(seconds*fps)+fps;i++){
  const time=i/fps
  while(current+1<stamps.length&&stamps[current+1].t-stamps[0].t<=time)current++
  lines.push('file '+stamps[current].filename)
  times.push(current)
}
const ff=args=>execFileSync('ffmpeg',['-loglevel','error','-y',...args],{cwd:dir,windowsHide:true})
writeFileSync(join(dir,'frames.txt'),lines.join('\n')+'\n')
writeFileSync(join(dir,'timing.json'),JSON.stringify({seconds,fps,endHoldSeconds:1,sourceFrames:stamps.length,indices:times}))
ff(['-f','concat','-safe','1','-i','frames.txt','-vf','setpts=N/(25*TB)','-r','25','-pix_fmt','yuv420p','-c:v','libx264','-threads','3',
    '-preset','veryfast','-crf','18','-movflags','+faststart','replay.mp4'])
ff(['-i','replay.mp4','-vf','fps=1/4,scale=370:-2,tile=4x5','-frames:v','1','replay.jpg'])
console.log({seconds,frames:times.length,duration:times.length/fps})
