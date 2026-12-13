// 先启动本机工作台，再运行 node tests/slots-ui.mjs。SKILL_PORT 和 STUDY 可覆盖端口和输出目录。
// 只通过蓝图、文件输入和下载操作工程。review 接口仅读取当前预览，用于核对引用及副本。
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'

const out=resolve(process.env.STUDY||join(homedir(),'Documents/SkillStudioDev/loadout/test-ui'))
const url='http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?review&graph'
const setup='普攻用普攻，技能用上挑击飞，大招用重击接横扫'
const sequence='普攻技能普攻大招'
const replace='把大招换成穿身再回到原地'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist'
]})
const page=await browser.newPage({viewport:{width:1536,height:966},acceptDownloads:true})
const report={url,steps:[],prompts:[],expectedFailures:[],errors:[]}
page.setDefaultTimeout(20000)
page.on('pageerror',e=>report.errors.push(e.message))
page.on('dialog',async d=>{
  if(d.type()==='confirm'&&d.message().includes('替换当前工程'))await d.accept()
  else{report.errors.push(d.message());await d.dismiss()}
})
const step=name=>{report.steps.push(name);console.log(name)}
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const alert=page.getByRole('alert')
const upload=path=>page.locator('header input[type=file]').setInputFiles(path)
const project=()=>page.evaluate(()=>JSON.parse(JSON.stringify(window.review.state().data.project)))
const same=async p=>assert.deepEqual(await project(),p)
const json=(file,data)=>writeFile(join(out,file),JSON.stringify(data,null,2))
const snap=file=>page.screenshot({path:join(out,file+'.jpg'),quality:88})
const ready=()=>page.waitForFunction(()=>window.review?.state().ready,undefined,{timeout:90000})
const stop=async()=>{if(await button('暂停').isVisible())await click('暂停')}
const stripId=({id,...fields})=>fields
const byRole=(p,role)=>p.slots.find(s=>s.role===role)
const kind=(p,s)=>s.melee?.kind??p.graph?.behaviors?.[s.id]?.kind

async function waitSize(skills,slots){
  await page.waitForFunction(([n,k])=>{
    const p=window.review.state().data.project
    return (p.skills.length===n&&(p.slots?.length??0)===k)||document.querySelector('[role=alert]')!==null
  },[skills,slots])
  if(await alert.isVisible())throw Error(await alert.innerText())
  await ready()
  await stop()
  const p=await project()
  assert.equal(p.skills.length,skills)
  assert.equal(p.slots?.length??0,slots)
  return p
}
async function prompt(text,first=false){
  report.prompts.push(text)
  await page.getByLabel('蓝图描述',{exact:true}).fill(text)
  await click(first?'生成蓝图':'修改选中')
}
async function tray(open){
  const bind=button('装入普攻')
  if(await bind.isVisible()!==open)await click('技能栏')
  await bind.waitFor({state:open?'visible':'hidden'})
}
async function save(file,p){
  const [download]=await Promise.all([page.waitForEvent('download'),click('保存')])
  assert.ok(download.suggestedFilename().endsWith('.skillproject'))
  await download.saveAs(join(out,file))
  assert.deepEqual(JSON.parse(await readFile(join(out,file),'utf8')),p)
}
async function reopen(file,p){
  await click('新建空工程')
  await waitSize(0,0)
  await upload(join(out,file))
  await waitSize(p.skills.length,p.slots?.length??0)
  await same(p)
}
async function reject(p,action,reason,file){
  await action()
  await alert.waitFor()
  const message=(await alert.innerText()).trim()
  assert.match(message,reason)
  report.expectedFailures.push({file,message})
  await same(p)
  await snap(file)
  await click('关闭提示')
  await alert.waitFor({state:'hidden'})
}
function unchanged(before,after){
  assert.deepEqual(after.skills.slice(0,before.skills.length),before.skills,'原动作发生变化')
  const ids=new Set(before.skills.map(q=>q.id))
  assert.deepEqual(after.graph.edges.filter(e=>ids.has(e.from)||ids.has(e.to)),before.graph.edges,
    '原连线发生变化或副本仍然连向原图')
  for(const id of ids)assert.deepEqual(after.graph.behaviors?.[id],before.graph.behaviors?.[id])
  assert.equal(new Set(after.skills.map(q=>q.id)).size,after.skills.length)
}
function links(p,nodes){
  const ids=nodes.map(q=>q.id)
  return p.graph.edges.filter(e=>ids.includes(e.from)||ids.includes(e.to)).map(e=>
    [ids.indexOf(e.from),ids.indexOf(e.to),e.when,e.passive,e.wait]).sort((a,b)=>a[0]-b[0]||a[1]-b[1])
}
const next=(a,b)=>[a,b,'finish',false,0]
const hit=(a,b)=>[a,b,'contact',true,0]
try{
  step('空工程通过蓝图描述绑定三类入口')
  await page.goto(url)
  await ready()
  await waitSize(0,0)
  await prompt(setup,true)
  const source=await waitSize(5,3)
  await button('装入普攻').waitFor() // 首次绑定自动展开
  assert.deepEqual(source.slots.map(s=>s.role),['basic','skill','ultimate'])
  assert.deepEqual(source.slots.map(s=>source.skills.findIndex(q=>q.id===s.entry)),[0,1,3])
  assert.deepEqual(source.skills.map(q=>kind(source,q)),['basic','rising','launch','heavy','sweep'])
  assert.deepEqual(links(source,source.skills),[hit(1,2),next(3,4)])
  await snap('01-bound')
  await tray(false)

  step('按技能栏顺序追加六个独立节点并保留命中分支')
  await prompt(sequence)
  const composed=await waitSize(11,3)
  unchanged(source,composed)
  assert.deepEqual(composed.slots,source.slots)
  const copies=composed.skills.slice(source.skills.length)
  assert.deepEqual(copies.map(stripId),[0,1,2,0,3,4].map(i=>stripId(source.skills[i])))
  assert.deepEqual(links(composed,copies),[next(0,1),hit(1,2),next(1,3),next(3,4),next(4,5)])
  assert.deepEqual(composed.graph.behaviors[copies[2].id],source.graph.behaviors[source.skills[2].id])
  assert.ok(await button('保存').isDisabled(),'未采用的预览不能替换原工程')
  await snap('02-copies')
  await click('采用')
  await save('loadout.skillproject',composed)
  await reopen('loadout.skillproject',composed)

  step('重开后换绑大招，原三个入口的动作和已编排副本不变')
  await prompt(replace)
  const changed=await waitSize(13,3)
  unchanged(composed,changed)
  const ultimate=byRole(composed,'ultimate'),rebound=byRole(changed,'ultimate')
  assert.deepEqual(changed.slots.filter(s=>s.role!=='ultimate'),composed.slots.filter(s=>s.role!=='ultimate'))
  assert.equal(rebound.id,ultimate.id)
  const travel=changed.skills.slice(-2)
  assert.equal(rebound.entry,travel[0].id)
  assert.deepEqual(travel.map(q=>kind(changed,q)),['dash','dash'])
  assert.deepEqual(travel.map(q=>changed.graph.behaviors[q.id].travel),['through','return'])
  assert.deepEqual(links(changed,travel),[next(0,1)])
  await snap('03-rebound')
  await click('退一步');await waitSize(11,3);await same(composed)
  await click('重做一步');await waitSize(13,3);await same(changed)
  await click('放弃');await waitSize(11,3);await same(composed)

  step('重选原图中的重击，增设另一个普攻位置并保留原槽')
  await tray(false)
  const index=composed.skills.findIndex(q=>q.id===ultimate.entry)
  await page.locator('[data-cue="'+(index+1)+'"] .cueHead strong').click()
  await page.waitForFunction(id=>window.review.state().data.skill?.id===id,ultimate.entry)
  await tray(true)
  await click('装入普攻')
  const extra=await waitSize(11,4)
  assert.deepEqual(extra.slots.slice(0,3),composed.slots)
  assert.equal(extra.slots[3].role,'basic')
  assert.equal(extra.slots[3].entry,ultimate.entry)
  assert.equal(new Set(extra.slots.map(s=>s.id)).size,4)
  assert.deepEqual({...extra,slots:composed.slots},composed)
  await snap('04-multiple')
  await click('放弃');await waitSize(11,3);await same(composed)
  await tray(false)

  step('超出段数时必须显示原因，工程保持不变')
  await reject(composed,()=>prompt(sequence),/16\s*段/,'05-capacity')
  step('无技能栏的旧工程可重开，可从当前节点绑定并保存')
  const legacy=structuredClone(source)
  delete legacy.slots
  await json('legacy.skillproject',legacy)
  await reopen('legacy.skillproject',legacy)
  await tray(true)
  await click('装入普攻')
  const upgraded=await waitSize(5,1)
  assert.equal(upgraded.slots[0].entry,legacy.skills[0].id)
  assert.equal(upgraded.slots[0].role,'basic')
  const {slots,...original}=upgraded
  assert.deepEqual(original,legacy)
  await click('采用')
  await save('upgraded.skillproject',upgraded)
  await reopen('upgraded.skillproject',upgraded)

  step('打开引用丢失的工程会报错并保留在编作品')
  const broken=structuredClone(upgraded)
  broken.slots[0].entry='00000000-0000-4000-8000-000000000000'
  await json('dangling.skillproject',broken)
  await reject(upgraded,()=>upload(join(out,'dangling.skillproject')),/格式|引用|不存在/,'06-dangling')
  assert.deepEqual(report.errors,[])
  report.passed=true
  console.log('通过',out)
}catch(e){
  report.passed=false
  report.failure={step:report.steps.at(-1),error:String(e.stack??e)}
  await snap('failure').catch(()=>{})
  await json('failure-state.json',{text:await page.locator('body').innerText().catch(()=>''),project:await project().catch(()=>null)})
  throw e
}finally{
  await json('report.json',report)
  await browser.close()
}
