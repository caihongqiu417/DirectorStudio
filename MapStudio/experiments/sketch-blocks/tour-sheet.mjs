import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const cwd=resolve(process.argv[2])
const report=JSON.parse(readFileSync(join(cwd,'report.json')))
const stairs=report.steps[0].name==='s00-empty'
const shots=stairs?[
  ['s07a-stairs','折返梯与平台'],['s09a-inside','从楼上看梯口'],['s19-third','两段楼梯通三层'],
  ['s14-court','穹顶留内院'],['s18-back','深凹轮廓的多尖顶'],['s11-existing','旧合院两侧加梯']
]:[
  ['a03-court','留内院'],['a07a-combined','内院两侧加盖'],['a09-pair','并排搭上层'],
  ['a15-dome','穹顶'],['a19-arches','深凹轮廓 · 连拱穹面'],['a12-swept','弧檐']
]
const ff=(args,input)=>execFileSync('ffmpeg',['-loglevel','error','-threads','2','-y',...args],{cwd,input})
const sheet=(pairs,name,cols,rows,width,top,caption)=>{
  const titles=pairs.map(([,txt],i)=>"drawtext=fontfile='C\\:/Windows/Fonts/msyh.ttc':text='"+txt+"':enable='eq(n,"+i+")':fontcolor=0x183b3b:fontsize="+caption+":x=18:y=h-"+(caption+14))
  ff(['-f','image2pipe','-framerate','1','-i','pipe:0','-vf',
    [top,'scale='+width+':-2','pad=iw:ih+'+(caption+28)+':0:0:color=0xffffff',...titles,
    'tile='+cols+'x'+rows+':padding=8:margin=8:color=0xe4e9e7'].join(','),
    '-frames:v','1','-q:v','2',name+'.jpg'],Buffer.concat(pairs.map(([file])=>readFileSync(resolve(cwd,file+'.jpg')))))
}
if(stairs&&process.argv[3]&&process.argv[4]){
  const ridge=resolve(process.argv[3]),older=resolve(process.argv[4])
  sheet([
    shots[4],[join(ridge,'r05-spire'),'穹顶上加尖顶'],shots[5],
    [join(older,'a19-arches'),'凹形连拱'],shots[3],[join(older,'a12-swept'),'弧檐'],
    shots[2],shots[0],['s09-up-return','从上层回看梯口']
  ],'buildings',3,3,464,'crop=1072:650:22:138',20)
}
sheet(shots,'gallery',3,2,510,'crop=1072:650:22:138',21)
sheet(stairs?[['s04a-detail','直梯'],['s07a-stairs','折返梯'],['s08-before','同机位看原版']]:
  [['a01a-court','留内院'],['a01b-upper','向上加盖'],['a01c-flat','平顶留院']],'choices',3,1,510,'crop=1072:692:22:94',21)
assert.deepEqual(report.errors,[])
const video=JSON.parse(execFileSync('ffprobe',['-loglevel','error','-show_entries','stream=duration,width,height,nb_frames,r_frame_rate','-of','json','walk.mp4'],{cwd}))
assert(Math.abs(+video.streams[0].duration-report.seconds)<.1)
writeFileSync(join(cwd,'video.json'),JSON.stringify(video,null,2))
ff(['-i','walk.mp4','-vf','fps=36/'+report.seconds+',scale=300:188,tile=6x6:padding=2','-frames:v','1','-q:v','3','contact.jpg'])
const start=report.steps.find(s=>s.name===(stairs?'s09-up-moving':'a06-reverse')).seconds
ff(['-ss',String(start+(stairs?-3.2:.85)),'-i','walk.mp4','-vf','fps='+(stairs?2:4)+',scale=320:200,tile=4x4','-frames:v','1','-q:v','2',stairs?'stairs.jpg':'door.jpg'])
console.log(video.streams[0])
