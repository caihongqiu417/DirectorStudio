// 仅此联调脚本读取外部星织仓库。工作台、SDK 与 tests 可独立使用。
import {execFileSync,spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {skillCatalog,mergeSkillCatalog} from '../sdk/catalog.mjs'
import {revise,validate} from '../sdk/index.mjs'

const root=resolve(import.meta.dirname,'..')
const star=resolve(process.env.SKILL_ROOT||join(root,'..','SkillStudio'))
const out=resolve(process.env.NPC_OUT||join(tmpdir(),'NpcSkillAudit'))
const read=file=>JSON.parse(readFileSync(file,'utf8'))
const save=(file,data)=>writeFileSync(join(out,file),JSON.stringify(data,null,2))
mkdirSync(out,{recursive:true})

// 由星织自己的依赖读取并校验原始工程，避免将时间预期写死在副本里。
const official=JSON.parse(execFileSync(process.execPath,['--import','tsx','--input-type=module','-e',`
  import {readFileSync,readdirSync} from 'node:fs'
  import {actionDuration,projectSchema} from './sdk/document.ts'
  const list=readdirSync('examples').filter(name=>name.endsWith('.skillproject'))
  console.log(JSON.stringify(list.map(file=>{
    const doc=projectSchema.parse(JSON.parse(readFileSync('examples/'+file,'utf8')))
    return {file,seconds:Object.fromEntries(doc.skills.map(s=>[s.id,actionDuration(s)]))}
  })))
`],{cwd:star,windowsHide:true,encoding:'utf8'}))
const example=file=>join(star,'examples',file)
for(const {file,seconds} of official){
  assert.deepEqual(skillCatalog(read(example(file))).skillSeconds,seconds,file)
}
console.log('星织动作时长一致',official.length,'份工程',official.reduce((n,row)=>n+Object.keys(row.seconds).length,0),'个技能')
const moon=join(root,'examples','moonlight.take.json')
const linked=example('02-linked.skillproject')
const original=read(moon)
const catalog=skillCatalog(read(linked))
const id=catalog.skills[0], shot=original.cues[3]
const expected=await revise({take:{...original,...mergeSkillCatalog(original,catalog)},index:3,
  beat:{...shot,skill:id}},{})
assert.equal(expected.skillSeconds[id],2)
assert.equal(expected.cues[3].frames,60)
assert.deepEqual(expected.cues.map(c=>c.frame),[0,73,165,235,295,369])
assert.equal(expected.frames,449)
assert.deepEqual(expected.pins,[original.pins[0],{shot:4,actor:'a',action:id},original.pins[2]])
const audio=take=>take.cues.map(c=>createHash('sha256').update(Buffer.from(c.pcm,'base64')).digest('hex'))
assert.deepEqual(audio(expected),audio(original))

const port=process.env.NPC_AUDIT_PORT||'47976'
const origin='http://127.0.0.1:'+port
const service=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...process.env,NPC_PORT:port},
  stdio:['ignore','pipe','inherit'],windowsHide:true})
let browser
try{
  await new Promise((resolve,reject)=>{
    service.once('error',reject)
    service.once('exit',()=>reject(Error('无法启动独立服务 '+origin)))
    service.stdout.once('data',resolve)
  })
  browser=await chromium.launch({channel:process.env.NPC_BROWSER||'chrome',headless:true,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:1440,height:980}})
  page.setDefaultTimeout(60000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(origin)
  await page.waitForSelector('#open:enabled')
  const open=async file=>{
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.click('#open')])
    await picker.setFiles(file)
    await page.getByText('作品已打开',{exact:false}).waitFor()
  }
  const download=async name=>{
    const [item]=await Promise.all([page.waitForEvent('download'),page.click('#save')])
    if(name)await item.saveAs(join(out,name))
    return validate(read(await item.path()))
  }
  const selectShot=()=>page.locator('#strip button').nth(3).click()
  const pin=page.locator('#pins .line').nth(1).locator('select').nth(2)
  await open(moon)
  await selectShot()
  assert.equal(await page.inputValue('#slider'),'235')
  await page.click('#add')
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.click('#library')])
  await picker.setFiles(linked)
  await page.waitForSelector('#skillInfo:not([hidden])')
  assert.equal(await page.inputValue('#dialog'),shot.text)
  assert.equal(await pin.inputValue(),shot.skill)
  await page.selectOption('#act',id)
  assert.equal(await page.locator('#act option:checked').textContent(),catalog.library[0].name)
  assert.deepEqual(await download(),original,'待重拍的选项不应写入作品')
  const [res]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/revise'),page.click('#retake')])
  assert.equal(res.status(),200)
  await page.getByText('只改了第 4 镜',{exact:false}).waitFor()
  assert.equal(await pin.inputValue(),id)
  const filename='moonlight-linked.npc.json'
  const edited=await download(filename)
  assert.deepEqual(edited,expected,'工作台和 SDK 重拍结果不同')
  await page.click('#undo')
  assert.deepEqual(await download(),original,'撤销没有恢复原作')
  await page.click('#redo')
  assert.deepEqual(await download(),edited,'重做与保存不一致')
  await page.reload()
  await page.waitForSelector('#open:enabled')
  await open(join(out,filename))
  await selectShot()
  assert.equal(await pin.inputValue(),id)
  assert.equal(await page.inputValue('#act'),id)
  assert.equal(await page.inputValue('#dialog'),shot.text)
  assert.deepEqual(await download(),edited,'重开后再次保存不一致')
  await page.screenshot({path:join(out,'skill-reopen.png')})
  assert.deepEqual(errors,[])
  save('skill-audit.json',{official,skill:id,fps:edited.fps,frames:edited.frames,
    cues:edited.cues.map(({frame,frames})=>({frame,frames})),pins:edited.pins,
    preservedPCM:audio(edited),undo:true,redo:true,reopen:true})
  console.log('导入、逐镜重拍、六镜 PCM、撤销、重做、重开检查通过',join(out,filename))
}finally{
  await browser?.close()
  service.kill()
}
