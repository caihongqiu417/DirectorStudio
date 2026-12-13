// node tests/cue-reel.mjs <cue-record directory> <drive-ui directory> <output>
import {execFileSync} from 'node:child_process'
import {mkdir,writeFile,copyFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const [cues,actions,out]=process.argv.slice(2)
await mkdir(out,{recursive:true})
const report={review:{}}
const path=(dir,name)=>join(dir,name+'.mp4')
const font="drawtext=fontfile='C\\:/Windows/Fonts/msyh.ttc'"
const inspect=f=>{
  const streams=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',f],{encoding:'utf8',windowsHide:true})).streams
  const v=streams.find(s=>s.codec_type==='video'),a=streams.find(s=>s.codec_type==='audio')
  assert.equal(v.r_frame_rate,'30/1')
  assert(Math.abs(+v.duration-a.duration)<.05)
  return +v.nb_frames
}
for(const name of ['动作对照','墨色连招']){
  const dest=path(out,name)
  await copyFile(path(actions,name),dest)
  report.review[name]={end:inspect(dest)-1,fps:30}
}
const args=[],filters=[],concat=[]
let total=0
function add(file,label){
  const i=args.length/2,n=inspect(file)
  args.push('-i',file)
  filters.push('['+i+':v]setpts=PTS-STARTPTS,pad=iw:ih+74:0:74:color=0x0b1928,'+font+
    ":text='"+label+"':fontcolor=0xb1f5e4:fontsize=31:x=42:y=20[v"+i+']',
    '['+i+':a]aresample=48000,apad,atrim=end_sample='+n*1600+',asetpts=PTS-STARTPTS[a'+i+']')
  total+=n
  concat.push('[v'+i+'][a'+i+']')
}
for(const [key,title] of [['素排','全身'],['全身','效果']]){
  add(path(cues,'晚突进-'+key),title+'     01    第 17 帧才冲，打空')
  add(path(cues,'提前突进-'+key),title+'     02    拖回第 3 帧，命中')
}
add(path(cues,'同时亮盾-演出'),'03    冲出去的时候，给自己加一个盾')
add(path(cues,'借招连段-演出'),'04    打中才接上从另一份作品借来的两招')
filters.push(concat.join('')+'concat=n='+concat.length+':v=1:a=1[v][a]')
const file=path(out,'在这帧加')
execFileSync('ffmpeg',['-y','-loglevel','error',...args,'-filter_complex',filters.join(';'),'-map','[v]','-map','[a]','-c:v','libx264','-threads','6','-crf','16','-preset','veryfast','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',file],{windowsHide:true})
assert.equal(inspect(file),total)
report.review['在这帧加']={end:total-1,fps:30}
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
console.log(report)
