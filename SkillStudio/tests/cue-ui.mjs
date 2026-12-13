// SKILL_PORT, STUDY, optional GUIDE=1. Real controls, actual browser preview, no project injection.
import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {beginGuide} from './guide-capture.mjs'
const out=resolve(process.env.STUDY)
await mkdir(out,{recursive:true})
process.env.TEMP=process.env.TMP=out
const url='http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?graph&review'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--ignore-gpu-blocklist','--disable-background-timer-throttling']})
const page=await browser.newPage({viewport:{width:1440,height:992},acceptDownloads:true})
const report={passed:false,errors:[],cases:[]}
page.setDefaultTimeout(12500)
page.on('pageerror',e=>report.errors.push(e.message))
page.on('dialog',async d=>{
  if(d.type()==='confirm'&&d.message().includes('替换当前工程'))await d.accept()
  else{report.errors.push(d.message());await d.dismiss()}
})
let guide
const snap=label=>page.screenshot({path:join(out,label+'.jpg'),quality:95})
const button=name=>page.getByRole('button',{name,exact:true})
const field=name=>page.getByLabel(name,{exact:true})
const click=el=>guide?guide.click(el):el.click()
const press=name=>click(button(name))
const pause=ms=>guide&&delay(ms)
const chapter=(...args)=>guide?.chapter(...args)
async function ready(n){
  await page.waitForFunction(n=>{
    const v=window.review?.state()
    return !!v?.ready&&v.data.project.skills.length===n
  },n,{timeout:24000})
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  return page.evaluate(()=>window.review.state().data.project)
}
async function speak(text){
  const input=field('蓝图描述')
  await click(input)
  await input.fill(text);await pause(520)
  await press('修改选中')
}
async function save(name,p){
  await press('采用')
  const [file]=await Promise.all([page.waitForEvent('download'),press('保存')])
  const path=join(out,name+'.skillproject')
  await file.saveAs(path)
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),p)
  return path
}
async function reopen(path,p){
  await press('新建空工程')
  await ready(0)
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),press('打开工程')])
  await picker.setFiles(path)
  assert.deepEqual(await ready(p.skills.length),p)
  await press('展开第1段蓝图')
}
async function inspect(label,p,hit){
  const i=Math.ceil(p.skills[0].release*p.fps-1e-8)
  const result=await page.evaluate(i=>{
    const {casts,motion,contacts}=window.review.combat(i,2)
    return {casts,motion,contacts,image:window.review.sample(i).image}
  },i)
  const {image,...data}=result
  await writeFile(join(out,label+'-出手.jpg'),Buffer.from(image.split(',')[1],'base64'))
  const dash=data.casts.find(c=>c.kind==='dash')
  if(p.graph.edges.some(e=>e.when==='start'&&p.graph.behaviors?.[e.to]?.kind==='dash')){
    const e=p.graph.edges.find(e=>p.graph.behaviors?.[e.to]?.kind==='dash')
    assert.equal(dash.start,e.wait)
  }
  const actual=data.casts[0].contacts.some(c=>c.target>0&&!c.immune)
  const pos=data.motion[0].pos
  const travel=Math.hypot(pos.x-p.actors[0].pos.x,pos.z-p.actors[0].pos.z)
  console.log(label,i,actual,travel,dash?.start)
  report.cases.push({label,frame:i,actual,travel,...data})
  assert.equal(actual,hit,label)
  return travel
}
try{
  await page.goto(url)
  await ready(0)
  if(process.env.GUIDE==='1')guide=await beginGuide(page,out)
  await chapter(1,'先试一次重击','点「加节点」选重击，再点「拉远试」。离开对手五米，这一下打不到。')
  await press('加节点')
  await press('重击')
  await ready(1)
  await press('拉远试')
  const base=await ready(1)
  const [a,b]=base.actors
  assert(Math.abs(Math.hypot(a.pos.x-b.pos.x,a.pos.z-b.pos.z)-5)<1e-5)
  await pause(1250)
  await press('采用')
  await press('展开第1段蓝图')
  await ready(1)
  await inspect('远处原稿',base,false)
  await snap('展开')
  await chapter(2,'把前冲放到蓄力里','沿上方时间尺找到第 3 帧，选「在这帧加」里的突进。看角色从哪里出手。')
  const ruler=field('本招时间尺')
  if(guide)await guide.scrub(ruler,3/Number(await ruler.getAttribute('max')))
  else{
    await ruler.focus()
    await ruler.press('Home')
    for(let i=0;i<3;i++)await ruler.press('ArrowRight')
  }
  await pause(380)
  assert.equal(await ruler.inputValue(),'3')
  await press('在这帧加')
  await press('突进')
  const early=await ready(2)
  assert.equal(early.graph.edges[0].when,'start')
  assert.equal(early.graph.edges[0].wait,.1)
  assert.deepEqual(early.skills[0],base.skills[0])
  await pause(1400)
  assert(await inspect('提前突进',early,true)>3.3)
  await snap('第3帧')
  const earlyPath=await save('提前突进',early)
  await chapter(3,'拖晚一点再看','把蓝色突进拖到出手时。动作、距离和范围保持原样，这次来不及冲到对手身边。')
  const flag=button('调整突进的时间')
  const release=page.locator('.cueGuide')
  if(guide)await guide.drag(flag,release)
  else{
    await flag.hover()
    const r=await release.boundingBox()
    await page.mouse.down()
    await page.mouse.move(r.x,r.y+15,{steps:12})
    await page.mouse.up()
  }
  const late=await ready(2)
  assert.equal(late.graph.edges[0].wait,17/30)
  const diff=structuredClone(early)
  diff.graph.edges[0].wait=late.graph.edges[0].wait
  assert.deepEqual(late,diff)
  await pause(1350)
  assert.equal(await inspect('晚突进',late,false),0)
  await snap('拖晚')
  await press('退一步')
  assert.deepEqual(await ready(2),early)
  await press('重做一步')
  assert.deepEqual(await ready(2),late)
  const path=await save('晚突进',late)
  await chapter(4,'保存再打开，接着改','打开刚才的工程，说「把突进挪到第3帧」。只改时间，这次又能打中了。')
  await reopen(path,late)
  await speak('把突进挪到第3帧')
  assert.deepEqual(await ready(2),early)
  await pause(1300)
  await inspect('口语改回',early,true)
  await press('采用')
  await chapter(5,'同一招还可以叠加效果','说「起手0.2秒后加个护盾」。挪动时间点，可以让盾先亮，也可以等冲过去再亮。')
  await speak('起手0.2秒后加个护盾')
  const both=await ready(3)
  assert.equal(both.graph.edges[1].wait,.2)
  assert.equal(both.graph.behaviors[both.graph.edges[1].to].kind,'shield')
  assert.deepEqual(both.graph.edges[0],early.graph.edges[0])
  await pause(1400)
  await inspect('突进和护盾',both,true)
  await snap('护盾')
  await speak('护盾晚3帧')
  const moved=await ready(3)
  assert.equal(moved.graph.edges[1].wait,.3)
  const onlyShield=structuredClone(both)
  onlyShield.graph.edges[1].wait=.3
  assert.deepEqual(moved,onlyShield)
  await pause(1500)
  const shieldPath=await save('前冲和护盾',moved)
  await chapter(6,'借来另一套作品里的招式','打开保存的作品，点「命中」和「借用其他作品」。可以只拿一招，也可以连后续一起拿。')
  await reopen(shieldPath,moved)
  await press('命中节点')
  const borrow=async(file,branch)=>{
    await press('借用其他作品')
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),press('打开技能工程或技能包')])
    await picker.setFiles(file)
    await field('借哪一招').waitFor()
    if(branch)await click(field('连同这招后面的分支一起借'))
    await pause(570)
    await snap(branch?'选择借用':'只借一招')
    await press('接上试试')
    await page.getByRole('dialog').waitFor({state:'hidden'})
  }
  await borrow(resolve('examples/02-linked.skillproject'),true)
  const copied=await ready(5)
  assert(copied.skills[3].animation)
  assert(copied.motions.some(m=>m.id===copied.skills[3].animation.source))
  assert.equal(copied.graph.edges[2].when,'contact')
  await pause(3250)
  const replay=await save('命中借来两段',copied)
  if(guide){report.guide=await guide.finish();guide=undefined;report.review={guide:{fps:30,end:report.guide.frames-1}}}
  await reopen(replay,copied)
  await inspect('重开借用',copied,true)
  assert.equal(report.cases.at(-1).casts.length,5)
  await snap('借用展开')
  await press('命中节点')
  await borrow(earlyPath,false)
  const single=await ready(6)
  assert.deepEqual(single.skills[5],{...early.skills[0],id:single.skills[5].id})
  await press('放弃')
  assert.deepEqual(await ready(5),copied)
  assert.deepEqual(report.errors,[])
  report.passed=true
}catch(e){
  await snap('failure')
  console.error(e.message.slice(0,620),e.stack?.split('\n').find(l=>l.includes('cue-ui.mjs')))
  process.exitCode=1
}finally{
  if(guide)await guide.finish().catch(()=>{})
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
  await browser.close()
}
