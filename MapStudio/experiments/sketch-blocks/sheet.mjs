import {readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {execFileSync} from 'node:child_process'

const cwd=resolve(process.argv[2])
const shots=[
  ['00-empty','01　空地起笔'],['02-fit','02　断笔补齐，保留凹角'],['02-roof','03　沿墙落下多坡顶'],
  ['04-cut','04　横划两米门洞'],['04-gable','05　双坡顶与山墙'],['04-flat','06　同机位换成平顶'],
  ['07-ceiling','07　从门外走进来，抬头看顶板'],['08-extend','08　掀顶续画，增加两个转角'],['09-return','09　屋面随墙更新'],
  ['13-before','10　打开上一版无顶工程'],['13-after','11　加陶红坡顶，调整坡度和出檐'],['13-roof-back','12　保存重开，绕到背面'],
]
const ffmpeg=(args,input)=>execFileSync('ffmpeg',['-loglevel','error','-y',...args],{cwd,input})
const filter=shots.map(([,label],i)=>
  "drawtext=fontfile='C\\:/Windows/Fonts/msyh.ttc':text='"+label+"':enable='eq(n,"+i+")':fontcolor=white:fontsize=24:x=20:y=12")
ffmpeg(['-f','image2pipe','-framerate','1','-i','pipe:0','-vf',
  ['scale=960:600','pad=960:650:0:50:color=0x163b3b',...filter,'tile=3x4:padding=8:margin=8:color=0xe4e9e7'].join(','),
  '-frames:v','1','-q:v','2','process.jpg'],Buffer.concat(shots.map(([name])=>readFileSync(join(cwd,name+'.jpg')))))
ffmpeg(['-i','process.jpg','-vf','scale=1440:-2','-q:v','2','preview.jpg'])
// Keep precisely the same view and crop on both sides.
ffmpeg(['-i','13-before.jpg','-i','13-after.jpg','-filter_complex',
  '[0:v]crop=760:554:160:160[a];[1:v]crop=760:554:160:160[b];[a][b]hstack',
  '-frames:v','1','-q:v','2','before-after.jpg'])
const report=JSON.parse(readFileSync(join(cwd,'report.json')))
const video=JSON.parse(execFileSync('ffprobe',['-loglevel','error','-show_entries','stream=duration,width,height,nb_frames,r_frame_rate','-of','json','walk.mp4'],{cwd}))
const frames=video.streams[0]
console.log(frames)
if(Math.abs(+frames.duration-report.seconds)>.1)throw Error('原速片时长偏差过大')
writeFileSync(join(cwd,'video.json'),JSON.stringify(video,null,2))
ffmpeg(['-threads','2','-i','walk.mp4','-vf','fps=24/'+report.seconds+',scale=360:225,tile=4x6','-frames:v','1','-q:v','2','contact.jpg'])
const start=report.steps.find(x=>x.name==='07-back').seconds+.7
ffmpeg(['-threads','2','-ss',String(start),'-i','walk.mp4','-vf','fps=3,scale=360:225,tile=4x4','-frames:v','1','-q:v','2','gate.jpg'])
