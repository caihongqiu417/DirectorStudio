import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'

const base=join(process.env.USERPROFILE,'Documents','ZaojingReview','SurfacePlay-1213')
Object.assign(process.env,{TEMP:base,TMP:base})
for(const suite of ['author2','cross2','old2']){
  const cwd=join(base,suite)
  const {frames}=JSON.parse(await readFile(join(cwd,'events.json'),'utf8'))
  // Browser delivery can arrive out of order. Use capture timestamps.
  frames.sort((a,b)=>a.t-b.t)
  await writeFile(join(cwd,'capture.txt'),frames.map(({t,file},i)=>"file '"+file+"'\nduration "+(frames[i+1]?Math.max(.001,frames[i+1].t-t):1)).join('\n')+'\n')
  const duration=frames.at(-1).t-frames[0].t
  const ffmpeg=(args)=>execFileSync('ffmpeg',['-y','-loglevel','error','-threads','2',...args],{cwd})
  ffmpeg(['-f','concat','-safe','0','-i','capture.txt','-fps_mode','vfr','-pix_fmt','yuv420p','-threads','2','-bf','0',
    '-c:v','libx264','-preset','veryfast','-crf','17','-movflags','+faststart','review.mp4'])
  const {streams:[info]}=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries',
    'stream=duration,nb_frames,width,height','-of','json','review.mp4'],{cwd,encoding:'utf8'}))
  const audit={...info,captured:frames.length,originalSeconds:duration}
  console.log(suite,audit)
  if(Math.abs(+info.duration-duration)>.25)throw Error('录屏和帧时间不符。')
  await writeFile(join(cwd,'video.json'),JSON.stringify(audit,null,2))
  ffmpeg(['-i','review.mp4','-vf','fps='+String(11/duration)+',scale=410:-1,tile=3x4','-frames:v','1','-q:v','3','review.jpg'])
}
