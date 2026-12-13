import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import {readFileSync} from 'node:fs'

const run=resolve(process.argv[2]), gallery=resolve(process.argv[3])
const {steps}=JSON.parse(readFileSync(join(run,'report.json'),'utf8'))
const time=steps.find(s=>s.name==='02-walk').seconds-1.35
function ffmpeg(args){
  execFileSync('ffmpeg',['-loglevel','error','-threads','2',...args],{cwd:run})
}
ffmpeg(['-ss',String(time),'-i','normal.mp4','-frames:v','1','-q:v','1','door-sample.jpg'])
const views=[
  ['00-empty','空白工程'],['01-connect','从端点续画折墙'],['02-opening','留出 1.6 × 2.2 米的门洞'],
  ['door-sample','行人体积穿门'],['03-reverse','转到墙背复核'],['06-one-piece','只给副本的一件换材质'],
  ['07-glb','拆开换成库内模型'],['11-existing-preview','旧工程追加弯廊'],[join(gallery,'court-fit'),'同一套工具搭院落']
]
const seq=views.map(([,title],i)=>
  '['+i+']scale'+"=1280:800,pad=1280:874:0:74:color=0x193831,drawtext=fontfile='C\\:/Windows/Fonts/msyh.ttc':text='0"+
  (i+1)+'    '+title+"':fontcolor=0xf9f7ee:fontsize=30:x=32:y=17,pad=1296:890:0:0:color=0x193831[s"+i+']')
seq.push(views.map((_,i)=>'[s'+i+']').join('')+'xstack=inputs=9:layout=0_0|1296_0|2592_0|0_890|1296_890|2592_890|0_1780|1296_1780|2592_1780,pad=3904:2670:16:0:color=0x193831')
ffmpeg([...views.flatMap(([f])=>['-i',f+'.jpg']),'-filter_complex_threads','2','-filter_complex',seq.join(';'),'-frames:v','1','-q:v','2','process.jpg'])
ffmpeg(['-i','process.jpg','-vf','scale=1248:-2','-q:v','2','small.jpg'])
