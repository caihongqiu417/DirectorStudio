// Each quadrant keeps its full 512 x 288 source. No interpolated frames.
import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import {writeFile} from 'node:fs/promises'
const root=resolve(process.argv[2])
const exec=(program,args)=>execFileSync(program,args,{cwd:root,windowsHide:true,encoding:'utf8'})
const columns=[
  ['v4','原模型 · 中性材质输入'],['lit','新输入 · 场景原有光照'],
  ['predicted','新模型 · 整段共用校色'],['beauty','对照 · 完整渲染']
]
const filter=columns.map(([,label],i)=>
  '['+i+':v]format=yuv420p,pad=512:328:0:40:color=0x101d20,'+
  "drawtext=fontfile='C\\:/Windows/Fonts/msyh.ttc':text='"+label+"':fontsize=18:fontcolor="+
  (i===2?'0x8ae9bd':'0xeeeeee')+':x=15:y=10[p'+i+']'
).join(';')+';[p0][p1][p2][p3]xstack=inputs=4:layout=0_0|512_0|0_328|512_328'
const clips=[]
for(const scene of ['arch','garden']){
  const args=columns.flatMap(([component])=>['-threads','1','-framerate','24','-start_number','1','-i','live/'+scene+'/%d-'+component+'.png'])
  exec('ffmpeg',['-loglevel','error','-n',...args,'-filter_complex_threads','1','-filter_complex',filter,
    '-c:v','libx264','-preset','fast','-threads','3','-crf','14','-pix_fmt','yuv420p','-movflags','+faststart',scene+'.mp4'])
  clips.push("file '"+scene+".mp4'")
}
await writeFile(join(root,'cuts.txt'),clips.join('\n'))
exec('ffmpeg',['-loglevel','error','-n','-f','concat','-safe','1','-i','cuts.txt','-c','copy','-movflags','+faststart','compare.mp4'])
const report=JSON.parse(exec('ffprobe',['-v','error','-select_streams','v:0','-count_frames',
  '-show_entries','stream=width,height,nb_read_frames,duration,avg_frame_rate','-of','json','compare.mp4'])).streams[0]
if(Number(report.nb_read_frames)!==192||report.avg_frame_rate!=='24/1')throw Error('回放帧数或帧率错误')
await writeFile(join(root,'film.json'),JSON.stringify(report,null,2))
console.log(report)
