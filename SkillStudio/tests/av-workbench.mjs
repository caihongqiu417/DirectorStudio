import assert from 'node:assert/strict'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright-core'
const out=resolve(process.env.STUDY||join(homedir(),'Documents/SkillStudioDev/blocks/av-'+Date.now()))
await mkdir(out,{recursive:true})
console.log(out)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist']})
const page=await browser.newPage({viewport:{width:1536,height:966},acceptDownloads:true})
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,170))})
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const state=()=>page.evaluate(()=>window.review.state().data)
const load=async file=>{
  await page.locator('header input[type=file]').setInputFiles(file)
  await page.waitForFunction(()=>window.review?.state().ready&&window.review?.state().data.skill)
}
const save=async(label,file)=>{
  const result=page.waitForEvent('download',{timeout:240000})
  await click(label)
  const item=await Promise.race([result,page.getByRole('alert').innerText({timeout:240000})])
  if(typeof item==='string')throw Error(item)
  await item.saveAs(join(out,file))
}
page.on('dialog',d=>d.accept())
try{
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48937)+'/?review&graph')
  await page.waitForFunction(()=>window.review?.state().ready)
  await load(resolve(process.env.INPUT||'examples/08-blueprint.skillproject'))
  const baseline=await state()
  await click('声音')
  await page.getByLabel('声音描述',{exact:true}).fill('蓄力像风，出手像丝绸，命中像玻璃碎开，护盾轻一点')
  await page.getByLabel('配乐描述').fill('古典，笛子和弦乐，慢一点，留点空')
  await page.getByLabel('混音描述').fill('命中时音乐让开一点，起势轻一点')
  await click('试听整段')
  await page.waitForFunction(()=>window.review.state().data.time>.4)
  await page.screenshot({path:join(out,'preview.jpg')})
  assert.deepEqual((await state()).project.skills,baseline.project.skills)
  await click('采用')
  await save('保存','work.skillproject')
  await save('导出','work.skillpack')
  const saved=JSON.parse(await readFile(join(out,'work.skillproject'),'utf8'))
  assert.ok(saved.soundtrack?.musicOn)
  await click('新建空工程');await load(join(out,'work.skillpack'))
  assert.deepEqual((await state()).project,saved)
  await click('AI 与精修')
  await click('全身')
  const n=Number(await page.getByLabel('作品帧').getAttribute('max'))
  const movies={}
  for(const camera of (process.env.CAMERAS||'素排,全身,反面,演出').split(',')){
    if(camera==='素排')await click('显示特效');else await click(camera)
    await page.waitForTimeout(500)
    await save('录像',camera+'.mp4')
    if(camera==='素排')await click('显示特效')
    const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,avg_frame_rate,duration,nb_frames,width,height,channels','-of','json',join(out,camera+'.mp4')],{encoding:'utf8',windowsHide:true}))
    assert.equal(probe.streams[1].channels,2)
    assert.equal(probe.streams[0].avg_frame_rate,'30/1')
    assert.ok(Math.abs(+probe.streams[0].duration- +probe.streams[1].duration)<.05)
    movies[camera]=probe.streams
    console.log(camera,probe.streams[0].nb_frames,probe.streams[1].duration)
  }
  await writeFile(join(out,'review.json'),JSON.stringify({n,movies,errors},null,2))
  assert.deepEqual(errors,[])
}catch(e){await page.screenshot({path:join(out,'failure.jpg')});console.log((await page.locator('body').innerText()).slice(0,450));throw e}
finally{await browser.close()}
