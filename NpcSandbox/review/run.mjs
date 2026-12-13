// 逐帧读取工作台实际的 WebGL 视口，避免录屏掉帧改变节奏。原声与视频共用作品帧号。
import {browser} from './check.mjs'
import {mix} from '../app/audio.mjs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {validate} from '../sdk/stage.mjs'
const file=process.argv[2]||'examples/letter.take.json'
const take=validate(JSON.parse(readFileSync(file)))
const name=basename(file).split('.')[0]
const out=process.env.NPC_OUT||'review'
const from=Number(process.env.NPC_FROM??0),until=Number(process.env.NPC_UNTIL??take.frames)
if(!Number.isInteger(from)||!Number.isInteger(until)||from<0||until>take.frames||from>=until)
  throw Error('无效作品帧区间')
mkdirSync(out,{recursive:true})
const pcm=join(tmpdir(),'npc-'+process.pid+'.f32')
writeFileSync(pcm,Buffer.from(mix(take).slice(from*800,until*800).buffer))
const {b,p}=await browser()
try{
  await p.goto('http://127.0.0.1:'+(process.env.NPC_PORT||47972)+'/app/check.html')
  await p.waitForFunction(()=>window.render)
  await p.evaluate(({take,w})=>{
    const canvas=document.querySelector('canvas')
    canvas.width=w;canvas.height=w*9/16
    window.record=(frame,view,spread)=>window.render(take,frame,view,spread)
  },{take,w:Number(process.env.NPC_WIDTH||960)})
  for(const kind of process.argv.length>3?process.argv.slice(3):['wide','reverse','auto','spacing']){
    const t=performance.now()
    const ff=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-vcodec','mjpeg','-framerate',String(take.fps),'-i','pipe:0',
      '-f','f32le','-ar','24000','-ac','1','-i',pcm,'-c:v','libx264','-threads','4','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k','-movflags','+faststart',join(out,name+'-'+kind+'.mp4')],{windowsHide:true,stdio:['pipe','ignore','inherit']})
    const done=once(ff,'exit')
    for(let f=from;f<until;f++){
      const data=await p.evaluate(([f,k])=>window.record(f,k==='spacing'?'wide':k,k==='spacing'?1.22:1),[f,kind])
      if(!ff.stdin.write(Buffer.from(data,'base64')))await once(ff.stdin,'drain')
    }
    ff.stdin.end()
    if((await done)[0])throw Error('FFmpeg 编码失败')
    console.log(kind,until-from,Math.round(performance.now()-t)+' ms')
  }
}finally{await b.close();(await import('node:fs')).unlinkSync(pcm)}
