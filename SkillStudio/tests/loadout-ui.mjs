// 主工作台从空工程创作，重开，逐帧取样并录制原速影片。STUDY 用于另存本次输出。
import assert from 'node:assert/strict'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright-core'
const out=resolve(process.env.STUDY||join(homedir(),'Documents/SkillStudioDev/loadout/run-'+Date.now()))
await mkdir(out,{recursive:true})
console.log(out)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist']})
const page=await browser.newPage({viewport:{width:1536,height:966},acceptDownloads:true})
const errors=[]
page.setDefaultTimeout(60000)
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,170))})
page.on('dialog',d=>d.accept())
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const state=()=>page.evaluate(()=>window.review.state().data)
const snap=name=>page.screenshot({path:join(out,name+'.jpg'),quality:87})
const load=async file=>{
  await page.locator('header input[type=file]').setInputFiles(file)
  await page.waitForFunction(()=>window.review?.state().ready&&window.review?.state().data.skill)
  await page.waitForTimeout(300)
}
const save=async(label,file)=>{
  const wait=page.waitForEvent('download',{timeout:240000})
  await click(label)
  const item=await Promise.race([wait,page.getByRole('alert').innerText({timeout:240000})])
  if(typeof item==='string')throw Error(item)
  await item.saveAs(join(out,file))
}
const pause=async()=>{if(await button('暂停').isVisible())await click('暂停')}
const blank=async()=>{
  await click('新建空工程')
  await page.waitForFunction(()=>!window.review.state().data.skill)
}
async function type(text,n){
  await page.getByLabel('蓝图描述').fill(text)
  await click((await state()).skill?'修改选中':'生成蓝图')
  await page.waitForFunction(n=>window.review.state().data.project.skills.length===n,n,{timeout:15000})
  await page.waitForTimeout(550)
  await pause()
}
async function audit(name){
  const at=(i,target)=>page.evaluate(([i,target])=>window.review.combat(i,target),[i,target])
  const casts=(await at(0)).casts
  const hits=casts.flatMap(c=>c.contacts.filter(h=>h.target>0&&!h.immune).map(h=>({name:c.name,target:h.target,sec:c.start+h.time})))
  const actual=[]
  for(const hit of hits){
    const i=Math.ceil(hit.sec*30-1e-6)
    const sample=await at(i,hit.target)
    const prev=await at(i-1,hit.target)
    actual.push({...hit,frame:i,previousGap:prev.surface,surface:sample.surface,tip:sample.tip})
    assert.ok(sample.contacts.some(e=>e.target===hit.target&&Math.abs(e.time-hit.sec)<1e-6))
  }
  const transitions=[]
  for(const c of casts.filter(c=>c.start>0&&c.kind!=='launch')){
    const i=Math.round(c.start*30)
    const series=[]
    for(let f=i-2;f<=i+3;f++)series.push((await at(f)).tip)
    const again=await at(i)
    const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
    assert.ok(dist(series[2],again.tip)<.0001)
    transitions.push({frame:i,tipStep:series.slice(1).map((p,j)=>dist(p,series[j]))})
  }
  console.log(name,casts.map(c=>c.name+'@'+c.start.toFixed(3)),actual.map(a=>[a.frame,a.surface.toFixed(4)]))
  await writeFile(join(out,name+'.json'),JSON.stringify({casts,actual,transitions},null,2))
  return {casts,actual}
}
const movies={}
async function film(name,camera){
  if(camera==='素排'){await click('全身');await click('显示特效')}
  else await click(camera)
  await page.waitForTimeout(320)
  const file=name+'.mp4'
  await save('录像',file)
  if(camera==='素排')await click('显示特效')
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,avg_frame_rate,duration,nb_frames,channels','-of','json',join(out,file)],{encoding:'utf8',windowsHide:true}))
  const [video,sound]=probe.streams
  assert.equal(video.avg_frame_rate,'30/1')
  assert.ok(Math.abs(+video.duration- +sound.duration)<.05)
  movies[name]={fps:30,end:+video.nb_frames-1}
  console.log(file,video.nb_frames)
  execFileSync('ffmpeg',['-y','-v','error','-i',join(out,file),'-vf','fps=5,scale=310:-2,tile=4x5','-frames:v','1',join(out,name+'.jpg')],{windowsHide:true})
}
const run=(process.env.CASES||'guard,shadow,mix,miss').split(',')
const phrases={
  guard:'技能用突进，普攻用普攻，大招用上挑击飞，落地再接强化普攻',
  shadow:'技能用穿身，普攻用普攻，大招用重击再回到原地'
}
const cameras=(process.env.CAMERAS||'素排,全身,反面,演出').split(',')
try{
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?review&graph')
  await page.waitForFunction(()=>window.review?.state().ready)
  await snap('start')
  for(const name of run){
    if((await state()).skill)await blank()
    if(name==='miss'){
      const doc=JSON.parse(await readFile(join(out,'guard.skillproject'),'utf8'))
      for(const a of doc.actors.slice(1))a.pos.x+=5
      await writeFile(join(out,'miss.skillproject'),JSON.stringify(doc,null,2))
      await load(join(out,'miss.skillproject'))
      const miss=await audit(name)
      assert.equal(miss.actual.length,0)
      assert.ok(!miss.casts.some(c=>c.kind==='launch'||c.kind==='empowered'))
    }else{
      await type(phrases[name]??phrases.shadow,name==='guard'?5:4)
      await snap(name+'-slots')
      if(name==='mix'){
        const orig=(await state()).project
        await type('把大招换成上挑击飞',6)
        const replaced=(await state()).project
        assert.deepEqual(replaced.slots.map(s=>s.id),orig.slots.map(s=>s.id))
        assert.deepEqual(replaced.skills.slice(0,4),orig.skills)
        await click('退一步');assert.deepEqual((await state()).project,orig)
        await click('重做一步');assert.deepEqual((await state()).project,replaced)
        for(const label of ['穿身','普攻','上挑击飞'])await page.locator('.slotName').getByText(label,{exact:true}).or(page.locator('.slotName').filter({hasText:new RegExp('^'+label+'$')})).first().click()
        await snap('mix-queue')
        await click('生成连招')
        await page.waitForFunction(()=>window.review.state().data.project.skills.length===10)
      }else await type('技能普攻大招',name==='guard'?10:8)
      await page.waitForTimeout(420);await pause()
      const candidate=(await state()).project
      assert.equal(candidate.previewEntry,candidate.skills[name==='guard'?5:name==='shadow'?4:6].id)
      await snap(name+'-composed')
      await click('采用');await save('保存',name+'.skillproject');await save('导出',name+'.skillpack')
      const doc=JSON.parse(await readFile(join(out,name+'.skillproject'),'utf8'))
      for(const ext of ['skillpack','skillproject']){
        await blank();await load(join(out,name+'.'+ext))
        const data=await state()
        assert.deepEqual(data.project,doc)
        assert.equal(data.skill.id,doc.previewEntry)
      }
      const result=await audit(name)
      assert.equal(result.actual.length,name==='guard'?3:2)
      if(name!=='shadow')assert.deepEqual(result.casts.find(c=>c.kind==='launch').targets,[2])
    }
    await click('AI 与精修')
    for(const camera of cameras)await film(name+'-'+camera,camera)
    await click('技能蓝图')
    await writeFile(join(out,'report.json'),JSON.stringify({review:movies,errors},null,2))
  }
  assert.deepEqual(errors,[])
}catch(e){await snap('failure');console.log((await page.locator('body').innerText()).slice(-530));throw e}
finally{await browser.close()}
