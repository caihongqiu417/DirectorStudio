// One browser, one visible player, no network. Frame grabs run after the six ended events.
import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

if(!process.argv[2]||!process.argv[3])throw Error('node movies-check.mjs <review02> <独立检查目录>')
const dir=resolve(process.argv[2]),out=resolve(process.argv[3])
await mkdir(join(out,'tmp'),{recursive:true})
process.env.TEMP=process.env.TMP=join(out,'tmp')
const run=(exe,args)=>execFileSync(exe,['-v','error','-threads','1',...args],{windowsHide:true,maxBuffer:4*1024*1024})
const source=[]
for(const key of ['dock','0','1'])for(const view of ['front','reverse']){
  const name=key+'-'+view+'.mp4'
  const data=JSON.parse(run('ffprobe',['-count_frames','-select_streams','v:0','-show_entries',
    'stream=nb_read_frames,r_frame_rate,duration,width,height,color_range,pix_fmt','-of','json',join(dir,name)])).streams[0]
  const frameCount=+data.nb_read_frames
  assert.equal(frameCount,key==='dock'?124:52)
  assert.equal(data.r_frame_rate,'24/1')
  source.push({name,frameCount,fps:24,width:data.width,height:data.height,duration:+data.duration,
    colorRange:data.color_range,pixelFormat:data.pix_fmt})
}
const executablePath=process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)
const args=['--disable-gpu','--disable-webgl','--disable-accelerated-video-decode','--disable-background-networking','--no-first-run']
const browser=await chromium.launch({headless:true,executablePath,args})
const report={browser:browser.version(),args,offline:true,errors:[],network:[],links:[],movies:[],keys:[],
  method:'原片帧数由 ffprobe 完整解码。浏览器丢帧取自 getVideoPlaybackQuality。迟帧指回调所报的预计显示时间比首个可观测帧推算的作品时间晚超过一帧。回调漏采可能源自主线程繁忙，不计入丢帧。截帧在六段播放全部结束后另做。'}
const save=()=>writeFile(join(out,'playback.json'),JSON.stringify(report,null,2))
try{
  const page=await browser.newPage({viewport:{width:1436,height:938},deviceScaleFactor:1,offline:true})
  page.on('pageerror',error=>report.errors.push(error.message))
  page.on('request',request=>{if(/^https?:/.test(request.url()))report.network.push(request.url())})
  await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort())
  await page.goto(pathToFileURL(join(dir,'index.html')).href)
  await page.waitForFunction(()=>document.querySelector('video').readyState>=2)
  assert.deepEqual(await page.locator('[data-movie]').evaluateAll(bs=>bs.map(b=>b.dataset.movie)),source.map(s=>s.name))
  await page.evaluate(()=>{
    const player=document.querySelector('video')
    let current,handle
    window.runs=[]
    function record(now,m){
      const frames=current.samples
      const ms=1000/24
      const expected=frames.length?frames[0].displayMs+1000*(m.mediaTime-frames[0].mediaTime):m.expectedDisplayTime
      frames.push({tick:Math.round(m.mediaTime*24),mediaTime:m.mediaTime,presented:m.presentedFrames,
        displayMs:m.expectedDisplayTime,lateMs:m.expectedDisplayTime-expected,callbackMs:now-m.expectedDisplayTime,
        late:m.expectedDisplayTime-expected>ms})
      handle=player.requestVideoFrameCallback(record)
    }
    document.addEventListener('play',()=>{
      current={playMs:performance.now(),samples:[]}
      handle=player.requestVideoFrameCallback(record)
    },true)
    document.addEventListener('playing',()=>{
      current.startMs??=performance.now()
      current.rate=player.playbackRate
    },true)
    document.addEventListener('ended',()=>{
      const q=player.getVideoPlaybackQuality()
      player.cancelVideoFrameCallback(handle)
      window.runs.push({...current,name:player.currentSrc.split('/').pop(),ended:player.ended,
        elapsed:(performance.now()-current.startMs)/1000,currentTime:player.currentTime,
        browserDuration:player.duration,totalVideoFrames:q.totalVideoFrames,dropped:q.droppedVideoFrames})
    },true)
  })
  await page.locator('#marathon').click()
  await page.waitForFunction(()=>window.runs.length===6||!document.querySelector('#alert').hidden,null,{timeout:120000})
  const runs=await page.evaluate(()=>window.runs)
  await writeFile(join(out,'samples.json'),JSON.stringify(runs,null,2))
  assert.equal(runs.length,6)
  for(const [i,{samples,...stats}] of runs.entries()){
    const meta=source[i]
    const seen=new Set(samples.map(s=>s.tick))
    const movie={...meta,...stats,firstFrameMs:stats.startMs-stats.playMs,observed:seen.size,
      notObserved:Array.from({length:meta.frameCount},(_,f)=>f).filter(f=>!seen.has(f)),
      lateFrames:samples.filter(s=>s.late).map(s=>s.tick),
      lateCount:samples.filter(s=>s.late).length,maxLateMs:Math.max(0,...samples.map(s=>s.lateMs))}
    report.movies.push(movie)
    assert.equal(meta.name,stats.name)
    assert(stats.ended&&stats.rate===1&&stats.elapsed>meta.duration-.18)
    assert(Math.abs(stats.currentTime-meta.duration)<.01)
    assert(samples.length>0)
    console.log(meta.name,meta.frameCount,stats.elapsed.toFixed(3),'late',movie.lateCount,'dropped',stats.dropped,'observed',seen.size)
  }
  await save()
  const viewport=page.locator('video')
  // A fractional left boundary would make Playwright round the shot one pixel wider.
  const nativeSize=await page.addStyleTag({content:'body{padding-inline:32px!important} video{width:1152px!important;height:516px!important} main{grid-template-columns:1154px 290px!important}'})
  for(const [index,movie] of report.movies.entries()){
    // For the encoded key frames compare the same pixels at native resolution.
    const frames=await page.evaluate(i=>{
      openClip(i,false)
      const list=current().cues.map(([,f])=>f)
      return list
    },index)
    await page.waitForFunction(()=>document.querySelector('video').readyState>=2)
    for(const tick of frames){
      const shown=await page.evaluate(n=>new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('定位超时 '+n)),10000)
        function sample(_,m){
          if(Math.round(m.mediaTime*24)===n){
            // The decoder callback can precede composition of the new frame.
            // Wait for seek completion and the next two presentation cycles.
            const presented=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
              clearTimeout(timer)
              if(frame()!==n)reject(Error('显示帧不符 '+n))
              else resolve(m.mediaTime)
            }))
            if(video.seeking)video.addEventListener('seeked',presented,{once:true})
            else presented()
          }
          else video.requestVideoFrameCallback(sample)
        }
        video.requestVideoFrameCallback(sample)
        seek(n)
      }),tick)
      const png=movie.name.replace('.mp4','-F'+tick+'.png')
      await viewport.screenshot({path:join(out,png)})
      report.keys.push({index,tick,shown,png})
    }
  }
  await nativeSize.evaluate(s=>s.remove())
  await page.evaluate(()=>openClip(0,false))
  await page.locator('#cues button').first().click()
  await page.waitForFunction(()=>!video.seeking&&frame()===30)
  for(const side of ['reverse','front']){
    await page.locator('[data-movie="dock-'+side+'.mp4"]').click()
    await page.waitForFunction(()=>video.paused&&!video.seeking&&video.readyState>=2&&frame()===30)
  }
  await page.locator('#next').click()
  await page.waitForFunction(()=>!video.seeking&&frame()===31)
  await page.locator('#prev').click()
  await page.waitForFunction(()=>!video.seeking&&frame()===30)
  await page.locator('#rate').click()
  assert.equal(await page.evaluate(()=>video.playbackRate),.5)
  await page.locator('#rate').click()
  report.links=await page.locator('a').evaluateAll(nodes=>nodes.map(n=>n.href))
  for(const link of report.links)assert(existsSync(fileURLToPath(link)),link)
  for(const width of [1436,390]){
    await page.setViewportSize({width,height:938})
    await page.screenshot({path:join(out,'page-'+width+'.png'),fullPage:true})
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  assert.deepEqual(report.network,[])
  assert.deepEqual(report.errors,[])
}finally{await browser.close();await save()}

// Verify that both panels, excluding labels, really differ. Keep browser and
// decoder results separate, allowing for the browser's YUV conversion.
function rgb(input,filter=[]){
  return run('ffmpeg',['-filter_threads','1','-i',input,...filter,'-frames:v','1','-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'])
}
for(const key of report.keys){
  const {width,height,name}=report.movies[key.index]
  const actual=rgb(join(out,key.png))
  const sourcePixels=rgb(join(dir,name),['-vf','select=eq(n\\,'+key.tick+')'])
  assert.equal(actual.length,width*height*3)
  assert.equal(actual.length,sourcePixels.length)
  let different=0,error=0,x1=0,y1=0,xx=0,yy=0,xy=0
  const n=actual.length
  for(let k=0;k<n;k++){
    const x=actual[k],y=sourcePixels[k]
    error+=Math.abs(x-y)
    x1+=x;y1+=y;xx+=x*x;yy+=y*y;xy+=x*y
  }
  for(let y=40;y<height-64;y++)for(let x=4;x<width/2-4;x++){
    const i=(y*width+x)*3,j=i+width*3/2
    if(Math.max(...[0,1,2].map(c=>Math.abs(actual[i+c]-actual[j+c])))>24)different++
  }
  // Full vs limited-range decoding can change contrast across the entire image.
  // Report the raw bias separately from the correlation of the spatial samples.
  key.rgbMeanError=error/n
  key.rgbMeanBias=(x1-y1)/n
  key.rgbCorrelation=(xy-x1*y1/n)/Math.sqrt((xx-x1*x1/n)*(yy-y1*y1/n))
  key.colorWarning=key.rgbMeanError>=6
  key.changedPixels=different
  assert(key.rgbCorrelation>.98&&key.changedPixels>100,key.png)
}
report.summary={
  ended:report.movies.filter(m=>m.ended).length,
  frameCount:report.movies.reduce((n,m)=>n+m.frameCount,0),
  observed:report.movies.reduce((n,m)=>n+m.observed,0),
  lateCount:report.movies.reduce((n,m)=>n+m.lateCount,0),
  dropped:report.movies.reduce((n,m)=>n+m.dropped,0),
  colorWarnings:report.keys.filter(k=>k.colorWarning).length
}
await save()
console.log('核对关键帧',report.keys.length)
