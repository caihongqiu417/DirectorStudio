// 可选的 UI 回归。使用本机临时浏览器配置，屏蔽所有网络，保留真实操作时间戳。
import { chromium } from 'playwright-core'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFileSync,readFileSync,mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { reviewFolder } from './record.mjs'

const root=reviewFolder(), dir=join(root,'ui')
mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({
  executablePath:process.env.CHROME_PATH??'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless:true,downloadsPath:dir,
  args:['--disable-gpu','--disable-gpu-compositing','--disable-accelerated-2d-canvas',
    '--disable-3d-apis','--disable-background-networking','--disable-extensions','--renderer-process-limit=1']
})
try {
  const ctx=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true})
  await ctx.route(/^https?:/,r=>r.abort())
  const p=await ctx.newPage(), errors=[], log=[], video=[]
  p.on('pageerror',e=>{console.error(e.message);errors.push(e.message)})
  const cdp=await ctx.newCDPSession(p)
  cdp.on('Page.screencastFrame',({data,metadata,sessionId})=>{
    const label='frame-'+String(video.length).padStart(5,'0')+'.jpg'
    writeFileSync(join(dir,label),Buffer.from(data,'base64'))
    video.push({label,t:metadata.timestamp})
    cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
  })
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:87,everyNthFrame:1})
  const ready=()=>p.waitForSelector('#play:enabled',{timeout:60000})
  const click=async id=>{await p.click('#'+id);await ready()}
  const read=id=>p.locator('#'+id).innerText()
  async function note(label) {
    log.push({label,frame:await read('num'),left:await read('left'),right:await read('right'),status:await read('status')})
    console.log(label,log.at(-1).status)
    await p.screenshot({path:join(dir,label+'.png')})
  }
  async function save(label) {
    const wait=p.waitForEvent('download')
    await click('save')
    const path=join(dir,label+'.json')
    await (await wait).saveAs(path)
    return JSON.parse(readFileSync(path,'utf8'))
  }
  await p.goto(pathToFileURL(join(root,'workbench.html')).href)
  await p.waitForSelector('#apply:enabled',{timeout:60000})
  await note('empty')
  await click('apply')
  const original=await save('original')
  await p.selectOption('#camera','back')
  await p.focus('#frame');await p.keyboard.press('Home')
  await click('play');await p.waitForTimeout(5410);await click('play')
  await p.focus('#frame');await p.keyboard.press('Home')
  await p.locator('#frame').evaluate(el=>{el.value=64;el.dispatchEvent(new Event('input'))})
  await p.fill('#value','0.135');await click('preview')
  await note('panel-compare')
  assert.deepEqual(await save('pending'),original)
  await click('apply')
  await p.selectOption('#shot','1');await ready()
  await p.selectOption('#camera','move')
  await p.fill('#value','0.765');await click('preview')
  await note('cord-compare')
  await click('apply')
  await p.selectOption('#shot','2');await ready()
  await p.selectOption('#camera','front')
  await p.uncheck('#enabled');await click('preview');await note('layers-disabled')
  assert.match(await read('right'),/关闭/)
  await click('cancel')
  await p.fill('#value','0.135');await click('preview');await click('apply')
  await p.selectOption('#shot','3');await ready()
  await p.uncheck('#enabled');await click('preview');await note('lift-disabled')
  assert.match(await read('right'),/连接已断开/)
  await click('cancel')
  await p.fill('#value','0.420');await click('preview');await note('lift-mass')
  await click('apply')
  const edited=await save('edited')
  assert.equal(edited.shots[2].rise,0.135)
  assert.equal(edited.shots[3].mass,0.42)
  assert.equal(edited.shots[0].sweep,0.135)
  assert.equal(edited.shots[1].reach,0.765)
  await click('undo');await note('undo-preview')
  assert.deepEqual(await save('before-undo'),edited)
  await click('apply')
  for (let i=0;i<3;i++) {await click('undo');await click('apply')}
  assert.deepEqual(await save('undo'),original)
  for (let i=0;i<4;i++) {await click('redo');await click('apply')}
  assert.deepEqual(await save('redo'),edited)
  await click('empty');await click('apply')
  await p.setInputFiles('#file',join(dir,'edited.json'))
  await p.waitForSelector('#apply:enabled',{timeout:60000})
  await note('reopen');await click('apply')
  assert.deepEqual(await save('reopened'),edited)
  await p.selectOption('#speed','.5')
  await click('play');await p.waitForTimeout(900);await click('play')
  await click('prev');await click('next')
  await note('half')
  assert.deepEqual(errors,[])
  await cdp.send('Page.stopScreencast')
  writeFileSync(join(dir,'audit.json'),JSON.stringify({log,video},null,2))
  const entries=video.map(({label,t},i)=>"file '"+label+"'\nduration "+Math.max(0.001,(video[i+1]?.t??t+0.2)-t))
  writeFileSync(join(dir,'edit.ffconcat'),entries.join('\n')+'\n')
} finally {
  await browser.close()
}
const render=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-threads','1','-filter_threads','1',
  '-f','concat','-i','edit.ffconcat','-vf','fps=30','-c:v','libx264','-threads','1','-preset','veryfast',
  '-crf','18','-pix_fmt','yuv420p','-movflags','+faststart','edit.mp4'],{cwd:dir,windowsHide:true,stdio:'inherit'})
assert.equal(render.status,0)
