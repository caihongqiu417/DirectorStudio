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
  const run=JSON.parse(await readFile(join(review,'transport.json'),'utf8'))
  const time=t=>{
    const c=Math.max(0,Math.floor(100*t))
    return '0:00:'+String(Math.floor(c/100)).padStart(2,'0')+'.'+String(c%100).padStart(2,'0')
  }
  let ass='[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 800\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: UI,Microsoft YaHei,22,&H00C3F0FF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,0,0,6,1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n'
  for(const f of run.log)ass+='Dialogue: 0,'+time(f.t)+','+time(f.t+1/run.rate)+',UI,,0,0,0,,跨坡试送     /     '+f.t.toFixed(1)+' 秒          在途 '+f.items.length+' 箱          送达 '+f.delivered+' / 6 箱\n'
  await writeFile(join(review,'status.ass'),ass)
  capture.sort((a,b)=>a.time-b.time)
  const timeline=[]
  let k=0
  for(let i=0;i/24<capture.at(-1).time-capture[0].time+.7;i++){
    while(k+1<capture.length&&capture[k+1].time-capture[0].time<=i/24)k++
    timeline.push('file ui/'+capture[k].file+'\noption framerate 24\nduration 0.041667')
  }
  await writeFile(join(review,'record.ffconcat'),'ffconcat version 1.0\n'+timeline.join('\n')+'\nfile ui/'+capture.at(-1).file+'\n')
  render(['-f','concat','-safe','0','-i','record.ffconcat','-vf','setpts=N/(24*TB),fps=24,scale=1280:800:flags=lanczos,setsar=1'],'operate.mp4')
  render(['-i','operate.mp4','-i','delivery.mp4','-filter_complex','[1:v]pad=1280:800:0:40:color=0x101a1d,ass=status.ass[b];[0:v][b]concat=n=2:v=1:a=0[out]','-map','[out]'],'play.mp4')
  console.log('operations',capture.length,capture.at(-1).time-capture[0].time)
}
