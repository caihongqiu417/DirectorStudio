import {execFileSync} from 'node:child_process'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

export async function check(page,dir,movie,result,{fps,frames,counts,firstUnsupported,equalOriginalCanvas}){
  const run=(exe,args)=>execFileSync(exe,['-v','error','-threads','1',...args],{windowsHide:true,maxBuffer:4*1024*1024})
  const stream=JSON.parse(run('ffprobe',['-count_frames','-select_streams','v:0','-show_entries',
    'stream=nb_read_frames,width,height,duration,r_frame_rate,color_range,color_space,color_primaries,color_transfer,pix_fmt',
    '-of','json',movie])).streams[0]
  result.stream=stream
  assert.equal(+stream.nb_read_frames,frames)
  assert.equal(stream.r_frame_rate,fps+'/1')
  assert.equal(stream.color_range,'tv')
  for(const key of ['color_space','color_transfer','color_primaries'])assert.equal(stream[key],'bt709')
  const file=join(dir,'review.html')
  await writeFile(file,'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>三栏对照 · 坐凳走位</title><style>body{margin:0;background:#101922}video{width:100%;display:block}</style><video controls playsinline muted preload="auto" src="bench-front.mp4"></video></html>')
  await page.setViewportSize({width:stream.width,height:stream.height})
  await page.goto(pathToFileURL(file).href)
  const playback=await page.evaluate(fps=>new Promise((resolve,reject)=>{
    // Attach the frame observer before assigning src, including for the first frame.
    const preview=document.querySelector('video'),video=document.createElement('video'),samples=[]
    const source=preview.src
    video.muted=true
    preview.replaceWith(video)
    video.playbackRate=1
    let start,handle
    const watch=setTimeout(()=>reject(Error('播放未结束')),90000)
    function record(now,m){
      const ideal=samples.length?samples[0].display+(m.mediaTime-samples[0].mediaTime)*1000:m.expectedDisplayTime
      samples.push({tick:Math.round(m.mediaTime*fps),mediaTime:m.mediaTime,display:m.expectedDisplayTime,
        lateMs:m.expectedDisplayTime-ideal,callbackDelay:now-m.expectedDisplayTime})
      handle=video.requestVideoFrameCallback(record)
    }
    video.onplaying=()=>{start??=performance.now()}
    video.onerror=()=>reject(Error('无法播放'))
    video.onended=()=>{
      clearTimeout(watch);video.cancelVideoFrameCallback(handle)
      const q=video.getVideoPlaybackQuality()
      resolve({elapsed:(performance.now()-start)/1000,ended:video.ended,rate:video.playbackRate,
        currentTime:video.currentTime,totalVideoFrames:q.totalVideoFrames,dropped:q.droppedVideoFrames,samples})
    }
    handle=video.requestVideoFrameCallback(record)
    video.src=source
    video.play().catch(reject)
  }),fps)
  const {samples,...stats}=playback
  await writeFile(join(dir,'samples.json'),JSON.stringify(samples,null,2))
  const seen=new Set(samples.map(s=>s.tick))
  Object.assign(result,stats,{frameCount:frames,observed:seen.size,firstUnsupported,counts,equalOriginalCanvas,
    lateFrames:samples.filter(s=>s.lateMs>1000/fps).map(s=>s.tick),maxLateMs:Math.max(0,...samples.map(s=>s.lateMs)),
    notObserved:Array.from({length:frames},(_,f)=>f).filter(f=>!seen.has(f)),keys:[],
    method:'原速播放到结束。相对于首个观测帧的作品节拍，预计显示时间晚超过一帧记作迟帧。未观测的回调和浏览器报告的丢帧分别统计。'})
  assert(result.ended&&result.rate===1&&result.elapsed>frames/fps-.2)
  result.lateCount=result.lateFrames.length
  assert(samples.length>0)
  assert(Math.abs(result.currentTime-frames/fps)<.01)
  console.log('ended',result.elapsed,result.totalVideoFrames,'observed',result.observed,'dropped',result.dropped,'late',result.lateFrames.length)
  const rgb=input=>run('ffmpeg',['-filter_threads','1','-i',input,'-frames:v','1','-threads','1','-pix_fmt','rgb24','-f','rawvideo','-'])
  for(const tick of [0,firstUnsupported-1,firstUnsupported,110,330,frames-1]){
    const time=await page.evaluate(({tick,fps})=>new Promise((resolve,reject)=>{
      const video=document.querySelector('video')
      const alarm=setTimeout(()=>reject(Error('定位失败 F'+tick)),12000)
      function arrived(now,m){
        if(Math.round(m.mediaTime*fps)===tick){clearTimeout(alarm);resolve(m.mediaTime)}
        else video.requestVideoFrameCallback(arrived)
      }
      video.requestVideoFrameCallback(arrived)
      video.currentTime=(tick+.1)/fps
    }),{tick,fps})
    const path=join(dir,'played-F'+tick+'.png')
    await page.screenshot({path})
    const a=rgb(path),b=rgb(join(dir,'frames',String(tick).padStart(4,'0')+'.png'))
    assert.equal(a.length,b.length)
    let diff=0,bias=0
    for(let k=0;k<a.length;k++){diff+=Math.abs(a[k]-b[k]);bias+=a[k]-b[k]}
    result.keys.push({tick,time,meanError:diff/a.length,meanBias:bias/a.length})
  }
  assert.deepEqual(result.errors,[])
  assert.deepEqual(result.network,[])
}
