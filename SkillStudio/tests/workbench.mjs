import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {homedir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {unzipSync} from 'fflate'

const dir=resolve(process.env.STUDY||join(homedir(),'Documents','SkillStudioDev','review-'+Date.now()))
await mkdir(dir,{recursive:true})
console.log(dir)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-background-timer-throttling']})
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
page.setDefaultTimeout(25000)
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.log(m.text())}})
const wait=()=>page.waitForFunction(()=>window.review?.state().ready)
const state=()=>page.evaluate(()=>window.review.state())
const snap=async id=>{await page.waitForTimeout(350);await page.screenshot({path:join(dir,id+'.png')})}
const click=name=>page.getByRole('button',{name,exact:true}).click()
const range=async(n,v)=>page.getByRole('slider',{name:n,exact:true}).evaluate((el,v)=>{
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v))
  el.dispatchEvent(new Event('input',{bubbles:true}))
},v)
const seek=async i=>{await range('作品帧',i);await page.waitForFunction(i=>Math.round(window.review.state().data.time*30)===i,i)}
const movie=async (file,frames)=>{
  const encoder=spawn('ffmpeg',['-v','error','-n','-f','image2pipe','-vcodec','mjpeg','-r','30','-i','pipe:0','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2','-c:v','libx264','-preset','fast','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',join(dir,file+'.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true})
  const logs=[]
  for(let i=0;i<=frames;i++){
    const {image,frame}=await page.evaluate(n=>window.review.sample(n),i)
    logs.push({i,contacts:frame.contacts,statuses:frame.statuses,shots:frame.shots.map(s=>s.pos)})
    const chunk=Buffer.from(image.split(',')[1],'base64')
    if(!encoder.stdin.write(chunk))await once(encoder.stdin,'drain')
  }
  encoder.stdin.end();assert.equal((await once(encoder,'exit'))[0],0)
  await writeFile(join(dir,file+'.json'),JSON.stringify(logs))
  console.log(file,logs.length,'frames')
}
try{
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48937)+'/?review')
  await wait()
  assert.equal((await state()).data.project.skills.length,0)
  await snap('01-empty')
  await click('冰蝶追踪')
  await page.waitForSelector('footer')
  if(!process.env.MODEL&&await page.getByRole('button',{name:'停止生成'}).count())await click('停止生成')
  await seek(41);await snap('02-draft')
  await seek(76);await snap('03-impact')
  assert.equal((await state()).frame.statuses.length,2)
  await click('对比原版')
  await page.waitForFunction(()=>!window.review.state().data.skill)
  await click('回到预览');await click('采用')
  await click('收起面板')
  await seek(44);await snap('04-flight')
  const before=(await state()).data.skill
  await click('路线');await click('更多参数 · 2')
  await range('拖尾保留',.85);await click('采用')
  const after=(await state()).data.skill
  assert.deepEqual({...before,trail:.85},after)
  await click('撤销');assert.equal((await state()).data.skill.trail,before.trail)
  await click('重做')
  await click('试验场')
  await page.getByLabel('外形',{exact:true}).selectOption('rogue')
  await wait();await click('采用');await click('收起面板')
  const [x,y]=await page.evaluate(()=>window.review.project(2))
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+70,y-10,{steps:10});await page.mouse.up()
  await click('采用');await seek(44)
  await snap('05-move')
  const p=(await state()).data.project
  assert.notEqual(p.actors[1].pos.x,1.8)
  for(const [button,name] of [['保存','test.skillproject'],['导出','test.skillpack']]){
    const get=page.waitForEvent('download')
    await click(button);await (await get).saveAs(join(dir,name))
  }
  assert.deepEqual(JSON.parse(await readFile(join(dir,'test.skillproject'),'utf8')),p)
  const files=unzipSync(await readFile(join(dir,'test.skillpack')))
  assert.deepEqual(JSON.parse(new TextDecoder().decode(files['project.json'])),p)
  assert.equal(WebAssembly.validate(files['runtime.wasm']),true)
  page.on('dialog',d=>d.accept())
  await click('新建空工程')
  await page.locator('header input[type=file]').setInputFiles(join(dir,'test.skillproject'))
  await wait()
  await page.waitForFunction(()=>window.review.state().data.skill?.trail===.85)
  assert.deepEqual((await state()).data.project,p)
  await click('新建空工程')
  await page.locator('header input[type=file]').setInputFiles(join(dir,'test.skillpack'))
  await page.waitForFunction(()=>window.review.state().data.skill?.trail===.85&&window.review.state().ready)
  assert.deepEqual((await state()).data.project,p)
  if(process.env.MOVIE){
    const n=Number(await page.getByLabel('作品帧').getAttribute('max'))
    await click('显示特效');await movie('plain',n)
    await click('显示特效');await movie('performance',n)
    await click('反面');await movie('reverse',n)
    await click('俯视');await movie('top',n)
  }
  await seek(43);await page.setViewportSize({width:1280,height:720});await click('造型');await snap('06-laptop')
  assert.deepEqual(errors,[])
  console.log('Passed interactive editing, history, swap, movement and re-open')
}catch(e){await snap('failure');console.log(await page.locator('body').innerText().catch(()=>''));throw e}
finally{await browser.close()}
