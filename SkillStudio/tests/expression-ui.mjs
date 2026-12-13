import {homedir as reviewHome} from 'node:os'
// node tests/expression-ui.mjs。CAMERAS=none 跳过录像，保留工程、界面和远程同帧对照。
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve,extname} from 'node:path'
import {chromium} from 'playwright-core'

const out=resolve(process.env.STUDY||reviewHome() + '/Documents/SkillStudioDev/impact/interface')
await mkdir(out,{recursive:true})
process.env.TEMP=process.env.TMP=out
const url='http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?review&graph'
const cameras=process.env.CAMERAS==='none'?[]:[...new Set((process.env.CAMERAS||'全身').split(/[,，]/).map(s=>s.trim()))]
assert.ok(cameras.every(name=>['全身','俯视','近景','反面','演出'].includes(name)))
const report={url,edits:[],review:{},errors:[]}
const defaults={amplitude:1,weight:1,shade:'light'}
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist']})
const page=await browser.newPage({viewport:{width:1536,height:966},acceptDownloads:true})
page.setDefaultTimeout(45000)
page.on('pageerror',e=>report.errors.push(e.message))
page.on('dialog',async d=>{
  if(d.type()==='confirm'&&d.message().includes('替换当前工程'))await d.accept()
  else{report.errors.push(d.message());await d.dismiss()}
})
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const alert=page.getByRole('alert')
const snap=name=>page.screenshot({path:join(out,name+'.jpg'),quality:92})
const describe=async(text,action)=>{
  await page.getByLabel('蓝图描述',{exact:true}).fill(text)
  await click(action)
}
async function state(n){
  await page.waitForFunction(n=>{
    const s=window.review?.state()
    return document.querySelector('[role=alert]')||s?.ready&&s.data.project.skills.length===n
  },n)
  if(await alert.isVisible())throw Error(await alert.innerText())
  if(await button('暂停').isVisible())await click('暂停')
  return page.evaluate(()=>{
    const {project,skill}=window.review.state().data
    return {project:JSON.parse(JSON.stringify(project)),selected:skill?.id}
  })
}
async function check(p,index,label){
  const {project,selected}=await state(p.skills.length)
  assert.equal(selected,p.skills[index].id,label+' 后选择发生跳转')
  assert.deepEqual(project,p,label+' 改动了无关字段')
  report.edits.push({label,selected,index,expression:p.skills[index].expression})
}
async function blank(){
  await click('新建空工程')
  await state(0)
}
async function save(action,name){
  const timeout=240000
  const itemPromise=Promise.race([page.waitForEvent('download',{timeout}),alert.innerText({timeout})])
  await click(action)
  const item=await itemPromise
  if(typeof item==='string')throw Error(item)
  const ext=extname(item.suggestedFilename())
  assert.ok(action==='录像'?['.mp4','.webm'].includes(ext):ext==='.skillproject')
  const file=name+ext
  await item.saveAs(join(out,file))
  await item.delete()
  return file
}
async function keepAndReopen(name,p){
  await click('采用')
  const path=join(out,await save('保存',name))
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),p,name+' 文件落盘不一致')
  await blank()
  await page.locator('header input[type=file]').setInputFiles(path)
  await check(p,0,name+' 重开')
}
async function selectSecond(){
  await page.locator('[data-cue="2"] .cueHead strong').click()
  if(await button('幅度与力度').getAttribute('aria-pressed')!=='true')await click('幅度与力度')
  await button('加大幅度').waitFor()
}
function change(p,index,patch){
  const next=structuredClone(p)
  const s=next.skills[index]
  s.expression={...defaults,...s.expression,...patch}
  return next
}
async function tune(p,label,patch){
  const next=change(p,1,patch)
  await click(label)
  await check(next,1,label)
  assert.deepEqual(await page.locator('.performanceBar output').allTextContents(),
    [next.skills[1].expression.amplitude+'×',next.skills[1].expression.weight+'×'])
  assert.equal(await button(next.skills[1].expression.shade==='ink'?'墨色':'亮色').getAttribute('aria-pressed'),'true')
  return next
}

async function ranged(name,p){
  await click('AI 与精修')
  const trace=[]
  for(const camera of cameras.length?cameras:['全身']){
    const label=name+'-'+camera
    await click(camera)
    if(await button('显示特效').getAttribute('aria-pressed')!=='true')await click('显示特效')
    await page.waitForFunction(c=>window.review.state().data.showFx&&
      Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()===c&&b.getAttribute('aria-pressed')==='true'),camera)
    await page.waitForTimeout(300)
    const {release}=p.skills[0]
    for(const offset of [.1,.2,.3]){
      const i=Math.ceil((release+offset)*p.fps)
      const {frame,image}=await page.evaluate(i=>window.review.sample(i),i)
      trace.push({camera,i,shots:frame.shots,contacts:frame.contacts})
      await writeFile(join(out,label+'-'+i+'.jpg'),Buffer.from(image.split(',')[1],'base64'))
    }
    if(!cameras.length)continue
    const file=await save('录像',label)
    const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_entries',
      'stream=codec_type,avg_frame_rate,duration,nb_read_frames,width,height','-of','json',join(out,file)],
    {encoding:'utf8',windowsHide:true}))
    const v=streams.find(s=>s.codec_type==='video'),audio=streams.find(s=>s.codec_type==='audio')
    assert.ok(v&&audio)
    const [a,b]=v.avg_frame_rate.split('/').map(Number)
    assert.equal(a/b,p.fps)
    const end=Number(v.nb_read_frames)-1
    assert.ok(end>=Math.ceil((release+.3)*p.fps))
    if(v.duration&&audio.duration)assert.ok(Math.abs(+v.duration- +audio.duration)<.05)
    report.review[label]={file,fps:p.fps,end,width:v.width,height:v.height}
    console.log(file,end+1,'帧')
  }
  await click('技能蓝图')
  assert.ok(trace.some(q=>q.shots.length),'需要在出手后看到飞行体')
  return trace
}

try{
  await page.goto(url)
  await page.waitForFunction(()=>window.review?.state().ready,undefined,{timeout:90000})
  assert.equal((await state(0)).project.skills.length,0)
  await click('普攻 → 重击 → 普攻')
  const base=(await state(3)).project
  assert.deepEqual(base.skills.map(s=>s.melee.kind),['basic','heavy','basic'])
  await click('采用')
  await selectSecond()
  await check(base,1,'点选中间一段')
  const wider=await tune(base,'加大幅度',{amplitude:1.2})
  const heavy=await tune(wider,'加重力度',{weight:1.2})
  const dark=await tune(heavy,'墨色',{shade:'ink'})
  const light=await tune(dark,'亮色',{shade:'light'})
  await click('退一步')
  await check(dark,1,'撤销亮色')
  await click('重做一步')
  await check(light,1,'重做亮色')
  await click('退一步')
  await check(dark,1,'恢复墨色')
  await snap('01-中间段调节')
  await click('关闭动作调节')
  await keepAndReopen('中间段',dark)
  await selectSecond()
  const again=await tune(dark,'加重力度',{weight:1.4})
  await snap('02-重开后再改')
  await click('关闭动作调节')
  await keepAndReopen('中间段再改',again)
  console.log('中间段编辑、撤销重做与两次重开通过')

  await blank()
  await describe('向对手沿直线发射一枚蓝色冰球','生成蓝图')
  const remote=(await state(1)).project
  assert.equal(remote.skills[0].shape,'orb')
  assert.equal(remote.skills[0].path,'line')
  assert.equal(remote.skills[0].target,'enemy')
  await keepAndReopen('远程亮色',remote)
  report.light=await ranged('亮色',remote)
  const ink=change(remote,0,{shade:'ink'})
  await describe('这招特效改成黑紫色','修改选中')
  await check(ink,0,'远程只改深色')
  await keepAndReopen('远程墨色',ink)
  report.ink=await ranged('墨色',ink)
  assert.deepEqual(report.ink,report.light,'改变特效深浅不应改变轨迹和接触')
  const changed=[]
  for(const {camera,i,shots} of report.light){
    if(!shots.length)continue
    const [lightFrame,darkFrame]=await Promise.all(['亮色','墨色'].map(name=>readFile(join(out,name+'-'+camera+'-'+i+'.jpg'))))
    if(!lightFrame.equals(darkFrame))changed.push({camera,i})
  }
  report.visibleDifferences=changed
  for(const camera of cameras.length?cameras:['全身']){
    assert.ok(changed.some(q=>q.camera===camera),camera+' 的飞行帧画面没有变化')
    if(!cameras.length)continue
    const dimensions=({fps,width,height,end})=>({fps,width,height,end})
    assert.deepEqual(dimensions(report.review['墨色-'+camera]),dimensions(report.review['亮色-'+camera]))
  }
  assert.deepEqual(report.errors,[])
  report.passed=true
  console.log('远程明暗、工程和同帧轨迹通过',out)
}catch(e){
  report.passed=false
  report.failure=String(e.stack??e)
  await snap('failure').catch(()=>{})
  throw e
}finally{
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
  await browser.close()
}
