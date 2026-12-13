import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

const parent=join(homedir(),'Documents','SkillStudioDev')
const dir=resolve(process.env.STUDY||join(parent,'author-'+Date.now()))
await mkdir(dir,{recursive:true})
console.log(dir)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist']})
const page=await browser.newPage({viewport:{width:1440,height:936},acceptDownloads:true})
page.setDefaultTimeout(45000)
const errors=[]
page.on('pageerror',e=>errors.push(String(e)))
const click=name=>page.getByRole('button',{name,exact:true}).click()
const slider=async(label,n)=>page.getByLabel(label,{exact:true}).evaluate((el,n)=>{
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(n))
  el.dispatchEvent(new Event('input',{bubbles:true}))
},n)
const snap=async name=>{await page.waitForTimeout(360);await page.screenshot({path:join(dir,name+'.png')})}
const state=()=>page.evaluate(()=>window.review.state())
const wait=()=>page.waitForFunction(()=>window.review?.state().ready)
const save=async name=>{
  const q=page.waitForEvent('download');await click('保存')
  await (await q).saveAs(join(dir,name+'.skillproject'))
}
const record=await page.context().newCDPSession(page)
const frames=[]
record.on('Page.screencastFrame',event=>{
  void record.send('Page.screencastFrameAck',{sessionId:event.sessionId}).catch(()=>{})
  frames.push([event.metadata.timestamp,Buffer.from(event.data,'base64')])
})
async function encode(){
  const files=[]
  for(let i=0;i<frames.length;i++){
    const file='edit-'+String(i).padStart(5,'0')+'.jpg'
    await writeFile(join(dir,file),frames[i][1])
    files.push('file '+file,'duration '+(i+1<frames.length?Math.max(.001,frames[i+1][0]-frames[i][0]):.7))
  }
  await writeFile(join(dir,'frames.txt'),files.join('\n'))
  execFileSync('ffmpeg',['-v','error','-y','-f','concat','-safe','0','-i','frames.txt','-vf','fps=30','-c:v','libx264','-threads','4','-preset','fast','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart','edit.mp4'],{cwd:dir,windowsHide:true})
}
try{
  await page.route('**/api/status',r=>r.fulfill({json:{app:'skillstudio'}}))
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48937)+'/?review')
  await wait()
  assert.equal((await state()).data.project.skills.length,0)
  await record.send('Page.startScreencast',{format:'jpeg',quality:89,everyNthFrame:1})
  await snap('01-empty')
  await page.getByLabel('技能描述').fill(process.env.PROMPT||'先腾空放出三枚青色螺旋，九片花瓣，金色拖尾，追踪对手并定身两秒，命中时红色涟漪，镜头推近，命中后自动生成一圈紫色星环环绕自己并加速')
  await page.waitForTimeout(900)
  await click('生成')
  await page.waitForSelector('.preview')
  await slider('作品帧',39);await snap('02-candidate')
  const a=(await state()).data.project
  assert.equal(a.skills.length,2)
  assert.equal(a.skills[0].form.count,9)
  assert.equal(a.skills[0].look.burst,'wave')
  assert.equal(a.skills[0].look.trail,'#ffc25c')
  await click('对比原版');await snap('03-original')
  assert.equal((await state()).data.project.skills.length,0)
  await click('回到预览');await click('采用')
  await click('反馈')
  await page.getByLabel('绽放形态').selectOption('spiral')
  await snap('04-spiral');await click('采用')
  await click('试验场')
  await page.getByLabel('环境',{exact:true}).selectOption(process.env.SCENE||'mist')
  await page.getByLabel('外形',{exact:true}).selectOption(process.env.RIG||'owl')
  await wait();await click('采用');await click('收起面板')
  await slider('作品帧',42);await snap('05-swapped')
  await click('试放');await page.waitForFunction(()=>window.review.state().data.time>3)
  await slider('作品帧',95);await snap('06-linked')
  const b=await state()
  assert.ok(b.frame.statuses.some(x=>x.effect==='root'))
  assert.ok(b.frame.statuses.some(x=>x.effect==='haste'))
  await save('chain')
  await record.send('Page.stopScreencast')
  await page.reload();await wait()
  assert.deepEqual((await state()).data.project,b.data.project)
  page.on('dialog',d=>d.accept())
  await click('新建空工程')
  await page.locator('.prompt input[type=file]').setInputFiles(process.env.REFERENCE||join(parent,'film1','全身.mp4'))
  await click('指定参考细节')
  await slider('参考时刻',24);await click('设为出手')
  await slider('参考时刻',40);await page.waitForTimeout(350)
  await page.locator('video').click({position:{x:260,y:154}})
  await page.getByLabel('参考数量').selectOption('3')
  await snap('07-pins');await click('用于下次生成')
  await page.getByLabel('技能描述').fill('两只晶蝶，抬手，追踪对手')
  await click('生成');await click('采用')
  const picked=(await state()).data.skill
  assert.equal(picked.release,.8)
  assert.equal(picked.count,3)
  assert.notEqual(picked.color,'#54eaff')
  await save('picked')
  await snap('08-corrected')
  assert.deepEqual(errors,[])
  console.log('Passed',b.data.project.skills.map(s=>s.name),frames.length,'capture frames, picked',picked.color)
  if(frames.length)await encode()
}catch(e){console.log(errors,await page.locator('body').innerText());await snap('failure');throw e}
finally{await browser.close()}
