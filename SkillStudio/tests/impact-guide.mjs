// 使用空工程录一次真实编辑。输出目录应为空，避免覆盖已验收的演示。
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright-core'
import {beginGuide} from './guide-capture.mjs'

const dir=resolve(process.env.STUDY)
await mkdir(dir,{recursive:true})
process.env.TEMP=process.env.TMP=dir
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--disable-background-timer-throttling']})
const page=await browser.newPage({viewport:{width:1440,height:992},acceptDownloads:true})
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('dialog',async d=>{
  if(d.type()==='confirm'&&d.message().includes('替换当前工程'))await d.accept()
  else{errors.push(d.message());await d.dismiss()}
})
const button=name=>page.getByRole('button',{name,exact:true})
const project=()=>page.evaluate(()=>JSON.parse(JSON.stringify(window.review.state().data.project)))
let guide
try{
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?graph&review')
  await page.waitForFunction(()=>window.review?.state().ready)
  assert.equal((await project()).skills.length,0)
  guide=await beginGuide(page,dir)
  const {chapter,click}=guide
  const press=name=>click(button(name))
  const select=()=>click(page.locator('[data-cue="2"] .cueHead strong'))
  await chapter(1,'搭一套连招','从空白开始，点「普攻 → 重击 → 普攻」。先看一遍，再点「采用」。')
  await press('普攻 → 重击 → 普攻')
  await button('采用').waitFor()
  await wait(2600)
  const base=await project()
  assert.deepEqual(base.skills.map(s=>s.melee.kind),['basic','heavy','basic'])
  await press('采用')
  await chapter(2,'只改中间这一下','点中「重击」，打开「幅度与力度」。把动作做大一点，再加重力度。')
  await select()
  if(await button('幅度与力度').getAttribute('aria-pressed')!=='true')await press('幅度与力度')
  await press('加大幅度')
  await wait(740)
  await press('加重力度')
  await wait(1100)
  const one=structuredClone(base)
  one.skills[1].expression={amplitude:1.2,weight:1.2,shade:'light'}
  assert.deepEqual(await project(),one)
  await press('关闭动作调节')
  await chapter(3,'整套换成墨色','在描述里说“这一套特效改成黑紫色”，点「修改选中」。前后两下保留原来的力度。')
  const field=page.getByLabel('蓝图描述',{exact:true})
  await click(field)
  await field.fill('')
  for(const ch of '这一套特效改成黑紫色'){
    await page.keyboard.insertText(ch)
    await wait(114)
  }
  await wait(640)
  await press('修改选中')
  await wait(2700)
  for(const s of one.skills)s.expression={amplitude:1,weight:1,...s.expression,shade:'ink'}
  assert.deepEqual(await project(),one)
  await chapter(4,'保存连招','点「采用」，再点顶部的「保存」。工程里会留下每一招和它们之间的连线。')
  await press('采用')
  const [item]=await Promise.all([page.waitForEvent('download'),press('保存')])
  const file=join(dir,'只加重中间一下.skillproject')
  await item.saveAs(file)
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),one)
  await chapter(5,'重开还能改','新建空工程，再打开刚才保存的文件。选中重击，看看幅度、力度和墨色。')
  await press('新建空工程')
  assert.equal((await project()).skills.length,0)
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),press('打开工程')])
  await picker.setFiles(file)
  await wait(850)
  await select()
  if(await button('幅度与力度').getAttribute('aria-pressed')!=='true')await press('幅度与力度')
  await wait(1800)
  assert.deepEqual(await project(),one)
  assert.deepEqual(await page.locator('.performanceBar output').allTextContents(),['1.2×','1.2×'])
  assert.equal(await button('墨色').getAttribute('aria-pressed'),'true')
  assert.deepEqual(errors,[])
  const result=await guide.finish()
  await writeFile(join(dir,'report.json'),JSON.stringify({...result,review:{guide:{fps:30,end:result.frames-1}},errors},null,2))
  console.log(result.movie,result.frames,result.seconds)
}catch(error){
  await page.screenshot({path:join(dir,'failure.jpg')}).catch(()=>{})
  await guide?.finish().catch(()=>{})
  throw error
}finally{await browser.close()}
