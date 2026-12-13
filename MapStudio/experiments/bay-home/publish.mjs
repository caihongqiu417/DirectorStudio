/** Assemble the local review folder; no upload or server dependency. */
import {dirname,join,resolve,isAbsolute,relative} from 'node:path'
import {pathToFileURL} from 'node:url'
import {copyFileSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
if(!process.env.MAP_DIST)throw Error('请指定独立输出目录')
const out=dirname(resolve(process.env.MAP_DIST)),src=import.meta.dirname
const file=name=>join(out,name)
const json=name=>JSON.parse(readFileSync(file(name),'utf8'))
const hd=['step0','step1','step2','step3','step4','day0'].map(n=>'gallery/'+n+'.jpg')
copyFileSync(file(hd.at(-1)),file('cover.jpg'))
copyFileSync(file('walk.mp4'),file('play.mp4'))
const inputs=hd.flatMap(i=>['-i',i])
const {width}=JSON.parse(execFileSync('ffprobe',['-v','error','-of','json','-show_entries','stream=width',file(hd[0])])).streams[0]
const layout=hd.map((_,i)=>(i%2)*width+'_'+Math.floor(i/2)*width*9/16).join('|')
execFileSync('ffmpeg',['-v','error','-y','-threads','2',...inputs,'-filter_complex','xstack=inputs=6:layout='+layout,
  '-frames:v','1','-q:v','3','process.jpg'],{cwd:out,windowsHide:true})
const html=readFileSync(join(src,'index.html'),'utf8')
for(const [,path] of html.matchAll(/(?:href|src|poster)="([^"#]+)"/g)){
  const r=relative(out,resolve(out,path))
  assert(!r.startsWith('..')&&!isAbsolute(r)&&statSync(file(path)).size>0,path)
}
for(const name of ['ui','public','walk-frames','gallery'])assert.deepEqual(json(name+'-errors.json'),[])
for(const name of ['reopened','ui-restored'])assert(json('checks.json').some(e=>e.identical===name))
writeFileSync(file('index.html'),html)
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--disable-gpu','--disable-background-networking','--disable-sync','--mute-audio','--disk-cache-dir='+file('cache')]})
try{
  const page=await browser.newPage({viewport:{width:1360,height:960}})
  const prefix=pathToFileURL(out).href+'/'
  await page.route('**/*',r=>r.request().url().startsWith(prefix)?r.continue():r.abort())
  await page.goto(pathToFileURL(file('index.html')).href)
  await page.screenshot({path:file('report.jpg'),quality:92})
  for(const selector of ['[data-light="dusk"]','[data-table="emptyTable"]','[data-view="7"]'])await page.locator(selector).click()
  await page.evaluate(async()=>{
    const imgs=Array.from(document.images)
    for(const image of imgs)image.loading='eager'
    await Promise.all(imgs.map(i=>i.decode()))
  })
  assert.equal(await page.locator('#hero').getAttribute('src'),'gallery/dusk0.jpg')
  const duration=await page.evaluate(async()=>{
    const times=[]
    for(const video of document.querySelectorAll('video')){
      video.muted=true
      await video.play()
      await new Promise((ok,no)=>{video.onended=ok;video.onerror=no;setTimeout(()=>no(Error('视频播放超时')),90000)})
      times.push({seconds:video.duration,rate:video.playbackRate,quality:video.getVideoPlaybackQuality().totalVideoFrames,
        dropped:video.getVideoPlaybackQuality().droppedVideoFrames})
    }
    return times
  })
  console.log(duration)
  assert.equal(duration.length,2)
  assert(Math.abs(duration[0].seconds-json('walk.json').frames.length/json('walk.json').fps)<.001)
  await page.setViewportSize({width:390,height:844})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  writeFileSync(file('report-check.json'),JSON.stringify(duration))
}finally{await browser.close()}
