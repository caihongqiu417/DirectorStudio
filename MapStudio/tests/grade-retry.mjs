/** A real rejected road edit. Use an existing graded project and an empty output folder. */
import {start,reports,base} from './driver.mjs'
import {record} from './record.mjs'
import {join} from 'node:path'
import {access,readFile,writeFile} from 'node:fs/promises'
import {unzipSync,strFromU8} from 'fflate'
import assert from 'node:assert/strict'
import {readWorld,compile,Session,RoadGradeAlternative} from '../dist/sdk/index.js'

const read=async path=>readWorld(JSON.parse(strFromU8(unzipSync(await readFile(path))['world.json'])))
const [, ,source,widthArg]=process.argv
const original=await read(source),road=original.nodes.find(n=>n.body.kind==='path'&&n.body.use==='road')
assert.ok(road)
const width=widthArg?Number(widthArg):road.body.width
assert.ok(widthArg?width>road.body.width&&road.body.gradeLimit:!road.body.gradeLimit)
const limit=road.body.gradeLimit??.18
const session=new Session(original),attempt={op:'replace',node:{...road,body:{...road.body,width,gradeLimit:limit}}}
const option=(()=>{try{session.propose([attempt])}catch(e){return e}})()
assert.ok(option instanceof RoadGradeAlternative)
const expected=structuredClone(original)
Object.assign(expected.nodes.find(n=>n.id===road.id).body,{width,gradeLimit:option.percent/100})
const report=compile(readWorld(expected)).ground.roadbeds.reports.get(road.id)
assert.ok(report.peakGrade<=option.percent/100+1e-6)
assert.throws(()=>session.propose([{op:'replace',node:{...road,body:{...road.body,width,gradeLimit:(option.percent-1)/100}}}]))
const prompt=widthArg?'只把这条路加宽到'+width+'米。':'帮我把这条路整平，别动路线。'
const log={prompt,source,limit,percent:option.percent,report,attempts:[]}
const {browser,page,snap,errors}=await start(1366,768)
let stop
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:90000})
const rev=async()=>Number(await page.locator('.app').getAttribute('data-rev'))
const button=name=>page.getByRole('button',{name,exact:true}).first()
const click=async name=>{await button(name).click({timeout:15000});await page.waitForTimeout(stop?420:120)}
const save=async(name,ref)=>{
  const file=join(reports,name+'.zaojing')
  assert.ok(!await access(file).then(()=>true,()=>false))
  const [dl]=await Promise.all([page.waitForEvent('download'),click('保存工程 Ctrl+S')])
  await dl.saveAs(file)
  assert.deepEqual(await read(file),ref)
  await ready()
}
const preview=page.locator('[data-review]')
const decide=async(yes=true)=>{
  await preview.waitFor()
  await ready()
  assert.ok(await button('保存工程 Ctrl+S').isDisabled())
  await click(yes?'确认写入':'放弃预览')
  await preview.waitFor({state:'detached'})
  await ready()
}
const test=async approve=>{
  const n=await rev()
  await page.getByLabel('这次改什么').selectOption('selected')
  await page.getByLabel('场景指令').fill(prompt)
  const [response]=await Promise.all([page.waitForResponse(r=>r.url()===base+'/api/chat',{timeout:120000}),click('生成预览')])
  log.attempts.push(await response.json())
  await page.locator('.notification.error,[data-review]').first().waitFor({timeout:120000})
  await ready()
  assert.equal(await rev(),n)
  assert.ok(!await preview.count())
  const message=await page.locator('.notification.error').innerText()
  assert.ok(message.includes(option.message))
  log.warning=message
  if(!approve){await snap('conflict');if(stop)await page.waitForTimeout(2000)}
  await click('预览放宽到 '+option.percent+'%')
  await preview.waitFor()
  await ready()
  const visible=await preview.innerText()
  assert.ok(visible.includes(option.percent+'%'))
  assert.equal(await rev(),n)
  if(!approve){
    log.preview=visible
    await click('看改动');await ready()
    await snap('alternative')
    await click('回原机位');await ready()
    await click('看改动');await ready()
    await click('对照原版');await ready()
    assert.ok(await button('确认写入').isDisabled())
    await snap('original')
    await click('返回预览');await ready()
  }
  await decide(approve)
  assert.equal(await rev(),n+Number(approve))
  await save(approve?'approved':'discarded',approve?expected:original)
}
try{
  await page.goto(base);await ready()
  if(process.env.RECORD==='1')stop=await record(page,reports,'retry')
  await page.locator('input[aria-label="打开工程"]').setInputFiles(source)
  await decide()
  await click('我的物件')
  await page.locator('.leafTitle').filter({has:page.getByText(road.name,{exact:true})}).first().click()
  await click('聚焦 F')
  await test(false)
  await test(true)
  await click('撤销 Ctrl+Z');await decide();await save('undo',original)
  await click('重做 Ctrl+Y');await decide();await save('redo',expected)
  await click('新建工程');await decide()
  await page.locator('input[aria-label="打开工程"]').setInputFiles(join(reports,'approved.zaojing'))
  await decide()
  await save('reopened',expected)
  await snap('reopened')
  assert.deepEqual(errors,[])
  log.success=true
  console.log('RETRY OK',option.percent,report.peakGrade)
}catch(e){
  log.failure=String(e)
  await snap('failure').catch(()=>{})
  throw e
}finally{
  await writeFile(join(reports,'trace.json'),JSON.stringify({...log,errors},null,2))
  try{if(stop)await stop()}finally{await browser.close()}
}
