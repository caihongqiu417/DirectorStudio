import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {homedir} from 'node:os'
const cwd=join(homedir(),'Documents/SkillStudioDev/contrib/stageart/review')
const encode=(args,output)=>execFileSync('ffmpeg',['-v','error','-y',...args,
  '-c:v','libx264','-threads','3','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',output],
  {cwd,windowsHide:true})
encode(['-i','old-wide.mp4','-i','wide.mp4','-i','bloom-old-fx.mp4','-i','bloom-fx.mp4',
  '-filter_complex','[0:v][1:v]hstack[a];[2:v][3:v]hstack[b];[a][b]concat=n=2:v=1:a=0[out]',
  '-map','[out]'],'compare.mp4')
encode(['-i','bloom-fx.mp4','-vf',
  'trim=start_frame=32:end_frame=67,setpts=PTS-STARTPTS,loop=loop=2:size=35:start=0,setpts=2*PTS,fps=30'],
  'slow-32-66.mp4')
