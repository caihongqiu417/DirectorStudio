/** 在单独的本地浏览器上下文中检查回放页，所有帧先加载到内存再按作品帧率播放。
 * 跨机的浏览器编解码能力不同，缓存重放单列统计，不能拿来估算推理性能。 */
import {chromium} from 'playwright-core'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {strict as assert} from 'node:assert'

const dir=resolve(process.argv[2])
const only=process.argv[3]
const verify=JSON.parse(readFileSync(join(dir,'verify.json'),'utf8'))
if(only)assert(verify.runs[only]?.movie)
const cache=mkdtempSync(join(dir,'cache-'))
process.env.TEMP=process.env.TMP=cache
const browser=await chromium.launchPersistentContext(join(cache,'profile'),{
  executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless:true,viewport:{width:1400,height:1010},args:['--disable-gpu','--disable-accelerated-video-decode',
    '--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-background-networking',
    '--no-first-run','--disable-extensions']})
try{
  const page=browser.pages()[0],errors=[],clips=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route(/^https?:/,r=>r.abort())
  await page.goto(pathToFileURL(join(dir,'index.html')).href)
  const sections=await page.locator('section').all()
  assert.equal(sections.length,verify.movies)
  for(const [i,s] of sections.entries()){
    const name=(await s.locator('video').getAttribute('src')).split('/')[0]
    if(only&&name!==only)continue
    const {frames,fps}=verify.runs[name]
    const button=s.getByRole('button').nth(1)
    await button.click()
    const target=Number(await button.getAttribute('data-time'))
    await page.waitForFunction(({i,target})=>{
      const v=document.querySelectorAll('video')[i]
      return v.readyState>=2&&!v.seeking&&Math.abs(v.currentTime-target)<.05
    },{i,target})
    // 先解码到独占缓存。PNG 保留 MP4 解码结果，不再经有损压缩
    const folder=join(cache,name)
    mkdirSync(folder)
    execFileSync('ffmpeg',['-v','error','-threads','1','-i',join(dir,name,'compare.mp4'),
      '-threads','1','-compression_level','1','-start_number','0',join(folder,'%d.png')],{windowsHide:true})
    const player=await browser.newPage()
    const html=join(folder,'index.html')
    writeFileSync(html,'<!doctype html><body style="background:#101923"><canvas style="max-width:100%"></canvas>')
    await player.goto(pathToFileURL(html).href)
    const timing=await player.evaluate(async({frames,fps})=>{
      const imgs=[]
      for(let i=0;i<frames;i++){
        const image=new Image()
        image.src=i+'.png'
        await image.decode()
        // 只等 img.decode 仍可能在播放时重新解码。保留实际位图并在计时前创建画布
        imgs.push(await createImageBitmap(image))
      }
      const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false})
      canvas.width=imgs[0].width
      canvas.height=imgs[0].height
      ctx.drawImage(imgs[0],0,0)
      await new Promise(done=>requestAnimationFrame(done))
      const started=performance.now(),times=[]
      for(let i=0;i<=frames;i++){
        const wait=started+i*1000/fps-performance.now()
        if(wait>0)await new Promise(done=>setTimeout(done,wait))
        if(i<frames){
          ctx.drawImage(imgs[i],0,0)
          times.push(performance.now()-started)
        }
      }
      const wallMs=performance.now()-started
      imgs.forEach(img=>img.close())
      return {wallMs,drawMs:times}
    },{frames,fps})
    await player.close()
    const late=timing.drawMs.filter((t,i)=>t>(i+1)*1000/fps).length
    clips.push({name,frames,fps,late,...timing})
    assert.equal(timing.drawMs.length,frames)
    writeFileSync(join(dir,only?'bitmap-'+only+'.json':'bitmap-playback.json'),JSON.stringify({errors,clips},null,2))
    console.log(name,frames,'帧',late,'帧超出一个帧间隔')
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
