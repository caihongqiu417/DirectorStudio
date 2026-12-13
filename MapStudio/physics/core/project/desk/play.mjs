// Play complete local movies from file URLs in one disconnected software browser.
import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdir,readdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
export async function offline(out,run){
  await mkdir(join(out,'tmp'),{recursive:true})
  process.env.TEMP=process.env.TMP=join(out,'tmp')
  const executablePath=process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)
  const args=['--disable-gpu','--disable-webgl','--disable-accelerated-video-decode','--disable-background-networking','--no-first-run','--single-process']
  const browser=await chromium.launch({executablePath,headless:true,args})
  const info={at:new Date().toISOString(),version:browser.version(),args,errors:[],network:[]}
  try{
    const page=await browser.newPage({offline:true,viewport:{width:1436,height:945}})
    page.on('pageerror',e=>info.errors.push(e.message))
    page.on('request',r=>{if(/^https?:/.test(r.url()))info.network.push(r.url())})
    await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort())
    await run(page,info)
    assert.deepEqual(info.network,[])
    assert.deepEqual(info.errors,[])
    info.completed=new Date().toISOString()
  }finally{
    await browser.close()
    await writeFile(join(out,'report.json'),JSON.stringify(info,null,2))
  }
}
export async function watch(page,info,dir,out){
  const files=(await readdir(dir)).filter(n=>n.endsWith('.mp4')).sort()
  assert(files.length)
  const view=join(out,'local.html')
  await writeFile(view,'<!doctype html><style>body{margin:0;background:#101623}video{display:block;width:100vw;height:100vh}</style>')
  await page.goto(pathToFileURL(view).href)
  info.movies=[]
  info.method='按编码帧率原样播放到结束。半速短片已在源文件重复每帧。预计显示比首帧推算时间晚超过一个帧间隔记作迟帧，浏览器丢帧和帧回调漏采分开统计。'
  for(const file of files){
    const path=join(dir,file)
    const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-threads','1','-count_frames','-select_streams','v:0',
      '-show_entries','stream=r_frame_rate,nb_read_frames,width,height,duration','-of','json',path],{windowsHide:true})).streams[0]
    const [num,den]=stream.r_frame_rate.split('/').map(Number)
    const fps=num/den,count=+stream.nb_read_frames
    const {frames,...observed}=await page.evaluate(({url,fps})=>new Promise((resolve,reject)=>{
      const v=document.createElement('video')
      document.body.replaceChildren(v)
      v.muted=true;v.playsInline=true;v.playbackRate=1
      const frames=[]
      let start,handle
      const alarm=setTimeout(()=>reject(Error('播放超时')),120000)
      function tick(now,m){
        const target=frames.length?frames[0].display+1000*(m.mediaTime-frames[0].time):m.expectedDisplayTime
        frames.push({tick:Math.round(m.mediaTime*fps),time:m.mediaTime,display:m.expectedDisplayTime,late:m.expectedDisplayTime-target})
        handle=v.requestVideoFrameCallback(tick)
      }
      v.onplaying=()=>{start??=performance.now()}
      v.onended=()=>{
        clearTimeout(alarm);v.cancelVideoFrameCallback(handle)
        const q=v.getVideoPlaybackQuality()
        resolve({rate:v.playbackRate,ended:v.ended,end:v.currentTime,seconds:(performance.now()-start)/1000,
          total:q.totalVideoFrames,dropped:q.droppedVideoFrames,frames})
      }
      handle=v.requestVideoFrameCallback(tick)
      v.onerror=()=>reject(Error('解码失败'))
      v.src=url;v.play().catch(reject)
    }),{url:pathToFileURL(path).href,fps})
    const seen=new Set(frames.map(f=>f.tick))
    const movie={file,fps,count,duration:+stream.duration,...observed,observed:seen.size,
      missedCallbacks:Array.from({length:count},(_,i)=>i).filter(i=>!seen.has(i)),
      lateFrames:frames.filter(f=>f.late>1000/fps).map(f=>f.tick),maxLateMs:Math.max(0,...frames.map(f=>f.late))}
    info.movies.push(movie)
    await writeFile(join(out,file+'.json'),JSON.stringify(frames))
    console.log(file,count,movie.seconds.toFixed(3),movie.observed,movie.dropped,movie.lateFrames.length)
    assert(movie.ended&&movie.rate===1&&Math.abs(movie.end-movie.duration)<.005&&movie.seconds>=movie.duration-.15)
    assert(seen.size)
  }
  info.summary={movies:files.length}
  for(const k of ['count','duration','seconds','observed','dropped'])info.summary[k]=info.movies.reduce((sum,m)=>sum+m[k],0)
  info.summary.late=info.movies.reduce((sum,m)=>sum+m.lateFrames.length,0)
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.argv[2]||!process.argv[3])throw Error('node play.mjs <mp4 所在目录> <独立检查目录>')
  const dir=resolve(process.argv[2]),out=resolve(process.argv[3])
  await offline(out,(p,info)=>watch(p,info,dir,out))
}
