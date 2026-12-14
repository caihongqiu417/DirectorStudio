// Actual offline editor. Read each frame through the same scrubber and canvas
// as a user. The assembled movie plays at the project rate even on a slow CPU.
import {chromium} from 'playwright-core'
import {existsSync} from 'node:fs'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {createTake} from '../../index.mjs'

const [input,fixtures,out,...tasks]=process.argv.slice(2)
const movie=tasks.includes('--video')
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const json=async path=>JSON.parse(await readFile(path,'utf8'))
await mkdir(out)
const dest=name=>join(out,name)
const executablePath=process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p))
const stats={input,clips:[],errors:[]}
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu','--disable-webgl',
  '--disable-background-networking','--disable-accelerated-video-decode','--no-first-run']})
const page=await browser.newPage({viewport:{width:1480,height:940},deviceScaleFactor:1})
page.setDefaultTimeout(240000)
page.on('pageerror',e=>{stats.errors.push(e.message);console.error(e)})
page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,200))})
page.on('dialog',d=>d.accept())
await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort())
const at=id=>page.locator('#'+id)
const click=id=>at(id).click()
async function wait(id){
  await page.waitForFunction(id=>document.querySelector('#status.bad')||!document.getElementById(id).matches(':disabled'),id)
  if(await page.locator('#status.bad').count())throw Error(await at('status').innerText())
}
const seek=i=>at('scrub').evaluate((slider,t)=>{slider.value=t;slider.dispatchEvent(new Event('input'))},i)
const snap=name=>page.screenshot({path:dest(name+'.png')})
const pixels=()=>page.evaluate(()=>document.querySelector('#a').toDataURL()===document.querySelector('#b').toDataURL())
const lane=async i=>page.locator('[data-lane="'+i+'"]').click()
async function shoot(name,source,view){
  await page.locator('[data-view="'+view+'"]').click()
  // Use lossless RGB frames and an explicit studio-range conversion. An MJPEG
  // intermediate may leave full-range tags on a stream decoded as limited range.
  const enc=spawn('ffmpeg',['-hide_banner','-loglevel','error','-n','-threads','1','-f','image2pipe','-c:v','png','-framerate',String(source.fps),
    '-i','-','-an','-threads','1','-vf','scale=in_range=full:out_range=limited:out_color_matrix=bt709,format=yuv420p,'+
      'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
    '-color_range','tv','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709',
    '-c:v','libx264','-preset','veryfast','-crf','15','-movflags','+faststart',
    dest(name+'.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true})
  const done=once(enc,'close')
  try{
    for(let i=0;i<source.frames.length;i++){
      const png=await page.evaluate(({tick,title,fps})=>{
        const $=id=>document.getElementById(id)
        $('scrub').value=tick
        $('scrub').dispatchEvent(new Event('input'))
        const w=$('a').width,h=$('a').height
        const film=document.createElement('canvas')
        film.width=w*2;film.height=h+104
        const c=film.getContext('2d')
        c.fillStyle='#121b24'
        c.fillRect(0,0,film.width,film.height)
        c.textBaseline='middle'
        c.fillStyle='#edf1f6'
        c.font='bold 18px Microsoft YaHei'
        c.fillText(title,14,19)
        c.font='16px Consolas'
        c.fillText('F '+String(tick).padStart(3,'0')+'   '+fps+' fps',w*2-158,19)
        for(const i of [0,1]){
          const x=i*w
          c.drawImage($(i?'b':'a'),x,40)
          c.fillStyle=i?'#91dfd1':'#ffc181'
          c.font='bold 16px Microsoft YaHei'
          c.fillText(i?$('right').textContent:$('left').textContent,x+14,h+59)
          c.font='15px Microsoft YaHei'
          c.fillStyle='#e0e7ed'
          c.fillText($(i?'stateB':'stateA').textContent,x+14,h+86,w-24)
        }
        c.fillStyle='#a8c3dd'
        c.fillRect(w-1,40,2,h)
        c.font='15px Microsoft YaHei'
        c.fillText($('detail').textContent,w*.53,19,w*1.16)
        return film.toDataURL('image/png').split(',')[1]
      },{tick:i,title:source.title,fps:source.fps})
      await new Promise((ok,no)=>enc.stdin.write(Buffer.from(png,'base64'),e=>e?no(e):ok()))
    }
  }finally{enc.stdin.end()}
  assert.equal((await done)[0],0)
}
function digest(take){
  const t=createTake(take),marks=[]
  try{
    for(let i=0;i<t.length;i++)marks.push(hash(t.at(i)))
    for(const fraction of [.8,.1,.6,.5,.9,.45,1]){const tick=Math.floor((t.length-1)*fraction);assert.equal(hash(t.at(tick)),marks[tick])}
    return hash(marks)
  }finally{t.dispose()}
}
async function run(index,key){
  const source=await json(join(fixtures,key+'.original.take.json'))
  const choose=source.systems.scene?.scene.interactions.find(c=>c.kind==='handoff')
  const dock=key==='dock',seat=key==='bench'
  if(index!==0||stats.clips.length){
    await at('library').selectOption(String(index))
    await wait('preview')
  }
  const info={key,display:await at('library').inputValue(),fps:source.fps,count:source.frames.length}
  assert.equal(info.display,String(index))
  assert.equal(+await at('scrub').getAttribute('max'),source.frames.length-1)
  const label=choose?'走位 · 接收者':'走位 · 演员'
  await at('choice').selectOption({label})
  await at(seat?'v0':'v2').fill(seat?'100':dock?'75':'20')
  const frame=seat?110:dock?30:24
  await seek(frame)
  assert(await pixels())
  info.before=await at('summary').innerText()
  console.log(key,info.before)
  await click('preview')
  await wait('approve')
  assert(await at('save').isDisabled())
  assert(!await pixels())
  info.after=await at('summary').innerText()
  info.compute=await at('status').innerText()
  await snap(key+'-edit')
  console.log('candidate',info.after)
  if(seat){
    info.alone={summary:info.after,compute:info.compute}
    assert.match(info.before,/落座 240 帧/)
    assert.match(info.after,/落座 0 帧/)
    assert.match(info.after,/坐空 240 帧/)
    assert.match(info.compute,/带座具走位/)
    await click('discard')
    await at('choice').selectOption({label:'带座具走位 · 演员'})
    await at('v0').fill('100')
    await click('preview')
    await wait('approve')
    info.after=await at('summary').innerText()
    info.compute=await at('status').innerText()
    assert.match(info.after,/落座 240 帧/)
    assert(!info.after.includes('坐空'))
    await snap(key+'-linked')
  }else if(dock){
    assert.match(info.before,/关节偏移 [1-9]/)
    assert.match(info.after,/关节偏移 0 帧/)
    assert.match(info.after,/碰布 0 帧/)
    assert.match(info.after,/物件入水 [1-9]/)
  }else{
    assert.match(info.before,/换手 1 帧/)
    assert.match(info.after,/换手 0 帧/)
    assert.match(info.after,/抓空 1 帧/)
    assert.match(info.after,/撞地冲量 1 帧/)
    await click('closeup')
    await snap(key+'-hands')
    await click('closeup')
    await lane(14)
    info.landing=+await at('scrub').inputValue()
    await snap(key+'-land')
  }
  if(movie&&!seat){
    await shoot(key+'-front',source,0)
    await shoot(key+'-reverse',source,1)
    await page.locator('[data-view="0"]').click()
  }
  await seek(frame)
  await click('approve')
  const event=page.waitForEvent('download')
  await click('save')
  const saved=dest(key+'.confirmed.take.json')
  await (await event).saveAs(saved)
  const restored=await json(saved)
  info.source=hash(restored)
  if(seat)assert.equal(hash(await json(join(fixtures,'bench.linked.take.json'))),info.source)
  if(!seat){
    const expected=await json(join(fixtures,key+'.moved.take.json'))
    assert.equal(hash(expected),info.source)
    info.digest=digest(restored)
    assert.equal(info.digest,digest(expected))
  }
  await click('undo');await wait('approve')
  assert(await pixels())
  await click('approve')
  await click('redo');await wait('approve')
  assert(!await pixels())
  await click('discard')
  assert(await pixels())
  await at('open').setInputFiles(saved)
  await page.waitForFunction(()=>document.querySelector('#revision').textContent==='V0'||document.querySelector('#status.bad'))
  await wait('preview')
  await seek(frame)
  assert(await pixels())
  assert.equal((await at('summary').innerText()).replaceAll(/（原 \d+）/g,''),info.after.replaceAll(/（原 \d+）/g,'')
    .split('　').filter(s=>!s.endsWith(' 0 帧')||s.startsWith('需复核')||s.startsWith('施力')).join('　'))
  info.reopened=true
  stats.clips.push(info)
  await writeFile(dest('result.json'),JSON.stringify(stats,null,2))
}
try{
  await page.goto(pathToFileURL(resolve(input)).href)
  await wait('preview')
  if(tasks.includes('--guard')){
    const {verifyGuard}=await import('../grade/guardui/check.mjs')
    await verifyGuard({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie,quick:tasks.includes('--quick')})
  }else if(tasks.includes('--ease')){
    const {verifyEase}=await import('../project/ease/check.mjs')
    await verifyEase({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie})
  }else if(tasks.includes('--angle')){
    const {verifyAngles}=await import('../project/angle/check.mjs')
    await verifyAngles({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie})
  }else if(tasks.includes('--stepfit')){
    const {verifyStepFit}=await import('../grade/stepfit/check.mjs')
    const prior=tasks.find(t=>t.startsWith('--from='))?.slice(7)
    await verifyStepFit({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie,prior})
  }else if(tasks.includes('--step')){
    const {verifyStep}=await import('../grade/stepui/check.mjs')
    const prior=tasks.find(t=>t.startsWith('--from='))?.slice(7)
    await verifyStep({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie,prior})
  }else if(tasks.includes('--knee')){
    const {verifyKnee}=await import('../grade/knee/check.mjs')
    const prior=tasks.find(t=>t.startsWith('--from='))?.slice(7)
    await verifyKnee({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie,prior})
  }else if(tasks.includes('--performance')){
    const {verifyPerformance}=await import('../project/performance/check.mjs')
    await verifyPerformance({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie})
  }else if(tasks.includes('--landing')){
    const {verifyLanding}=await import('../project/landing/check.mjs')
    await verifyLanding({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie})
  }else if(tasks.includes('--sole')){
    const {verifyDrive}=await import('../grade/drive-check.mjs')
    const paired=tasks.find(t=>t.startsWith('--calf='))?.slice(7)
    await verifyDrive({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie,paired})
  }else if(tasks.includes('--rehearse')){
    const {verifyRehearsal}=await import('../project/rehearse-check.mjs')
    await verifyRehearsal({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie})
  }else if(tasks.includes('--contact')){
    const {verifyContact}=await import('../project/contact/check.mjs')
    await verifyContact({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie})
  }else if(tasks.includes('--native')){
    const {verifyPackages}=await import('../project/ui-check.mjs')
    await verifyPackages({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie})
  }else for(const [index,key] of ['dock','0','1','bench'].entries()){
    if(tasks.some(s=>!s.startsWith('--'))&&!tasks.includes(key))continue
    await run(index,key)
  }
  assert.deepEqual(stats.errors,[])
}finally{
  await writeFile(dest('result.json'),JSON.stringify(stats,null,2))
  await browser.close()
}
