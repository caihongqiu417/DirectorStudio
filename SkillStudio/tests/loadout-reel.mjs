// node tests/loadout-reel.mjs <tests/loadout-ui.mjs 输出目录>
import {readFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
const dir=resolve(process.argv[2])
const {review}=JSON.parse(await readFile(join(dir,'report.json'),'utf8'))
const pieces=[
  ['guard','01     突进   /   普攻   /   上挑命中后，落地追击'],
  ['shadow','02     穿身   /   普攻   /   重击后回位'],
  ['mix','03     保留穿身和普攻，换成上挑击飞'],
  ['miss','04     站远再试第一套，挥空后不追击']
]
const args=['-y','-v','error']
const filters=[]
let concat='',frames=0
for(const [i,[key,label]] of pieces.entries()){
  const name=key+'-演出'
  const {end,fps}=review[name]
  assert.equal(fps,30)
  frames+=end+1
  args.push('-threads','2','-i',join(dir,name+'.mp4'))
  filters.push('['+i+":v]drawtext=fontfile='C\\:/Windows/Fonts/msyh.ttc':text='"+label+"':fontsize=28:fontcolor=white:x=46:y=40:box=1:boxborderw=15:boxcolor=0x0c1824@0.82,setpts=PTS-STARTPTS[v"+i+']')
  filters.push('['+i+':a]apad,atrim=duration='+(end+1)/fps+',asetpts=PTS-STARTPTS[a'+i+']')
  concat+='[v'+i+'][a'+i+']'
}
filters.push(concat+'concat=n='+pieces.length+':v=1:a=1[v][a]')
const file=join(dir,'实测连招.mp4')
execFileSync('ffmpeg',[...args,'-filter_complex',filters.join(';'),'-map','[v]','-map','[a]','-r','30','-threads','3','-c:v','libx264','-preset','fast','-crf','15','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-movflags','+faststart',file],{windowsHide:true,stdio:'inherit'})
const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,nb_frames,avg_frame_rate,duration','-of','json',file],{encoding:'utf8',windowsHide:true}))
assert.equal(+streams[0].nb_frames,frames)
assert.ok(Math.abs(+streams[0].duration- +streams[1].duration)<.04)
console.log(file,streams)
