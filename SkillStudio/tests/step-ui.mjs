// 从空白搭连续走位，保存重开后逐帧检查角色和实际出手。
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'

const out=resolve(process.env.STUDY)
await mkdir(out,{recursive:true})
process.env.TEMP=process.env.TMP=out
const prompt='突进，普攻，穿身，上挑击飞，落地再接强化普攻，回位'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11']})
const page=await browser.newPage({viewport:{width:1536,height:966},acceptDownloads:true})
const report={prompt,review:{},errors:[]}
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const project=()=>page.evaluate(()=>JSON.parse(JSON.stringify(window.review.state().data.project)))
page.on('dialog',async d=>{
  if(d.type()==='confirm'&&d.message().includes('替换当前工程'))return d.accept()
  report.errors.push(d.message())
  await d.dismiss()
})
page.on('pageerror',e=>report.errors.push(e.message))
async function download(label,path){
  const [item]=await Promise.all([page.waitForEvent('download',{timeout:180000}),click(label)])
  await item.saveAs(path)
  await item.delete()
}
async function ready(count){
  await page.waitForFunction(n=>window.review?.state().ready&&window.review.state().data.project.skills.length===n,count)
  if(await button('暂停').isVisible())await click('暂停')
}
try{
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?review&graph')
  await ready(0)
  await page.getByLabel('蓝图描述',{exact:true}).fill(prompt)
  await click('生成蓝图')
  await ready(7)
  const p=await project()
  await click('采用')
  const path=join(out,'穿身追击.skillproject')
  await download('保存',path)
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),p)
  await click('新建空工程')
  await ready(0)
  await page.locator('header input[type=file]').setInputFiles(path)
  await ready(7)
  assert.deepEqual(await project(),p)
  await page.screenshot({path:join(out,'七段蓝图.jpg')})
  const fps=p.fps,end=Math.ceil(Number(await page.getByLabel('回看进度').getAttribute('max'))*fps)
  const frames=[]
  const at=i=>page.evaluate(f=>window.review.combat(f),i)
  const {casts}=await at(0)
  const actual=casts.flatMap(c=>c.contacts.filter(h=>h.target>0&&!h.immune).map(h=>({
    name:c.name,frame:Math.ceil((c.start+h.time)*fps-1e-6),sec:c.start+h.time,target:h.target
  })))
  console.log(end,casts.map(c=>[c.name,c.start]),actual)
  assert.equal(casts.length,7)
  for(let i=0;i<=end;i++){
    const {motion,ankleL,ankleR,hip,chest,tip,hand,foot}=await at(i)
    const logical=motion.find(m=>m.target===p.actors[0].id).pos
    frames.push({frame:i,logical,ankleL,ankleR,hip,chest,tip,hand,foot})
  }
  await writeFile(join(out,'sequence.json'),JSON.stringify({name:'穿身追击',casts,actual,fps,end,frames},null,2))
  const distance=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)
  assert.ok(distance(frames[0].logical,frames.at(-1).logical)<.01)
  const hit=casts.filter(c=>['basic','rising','empowered'].includes(c.kind))
  assert.equal(hit.length,3)
  assert.ok(hit.every(c=>c.contacts.some(h=>h.target>0&&!h.immune)))
  for(const {frame} of actual)assert.ok(distance(frames[frame].hand,(await at(frame)).hand)<.0001)
  if(process.env.CAMERAS!=='none'){
    await click('AI 与精修')
    for(const camera of ['素排','反面','演出']){
      await click(camera==='素排'?'全身':camera)
      if((await button('显示特效').getAttribute('aria-pressed')==='true')!==(camera!=='素排'))await click('显示特效')
      await page.waitForTimeout(300)
      const file=join(out,camera+'.mp4')
      await download('录像',file)
      const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',file]))
      const video=streams.find(s=>s.codec_type==='video')
      assert.equal(+video.nb_read_frames,end+1)
      assert.ok(streams.some(s=>s.codec_type==='audio'&&s.nb_read_frames>0))
      report.review[camera]={fps,end}
    }
  }
  assert.deepEqual(report.errors,[])
  report.passed=true
}catch(e){
  await page.screenshot({path:join(out,'failure.jpg')}).catch(()=>{})
  throw e
}finally{
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
  await browser.close()
}
