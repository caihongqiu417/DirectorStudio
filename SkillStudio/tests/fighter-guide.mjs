// 真实页面录屏，包含玩家输入、节点调整、插入、撤销、采用和保存。
import assert from 'node:assert/strict'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium} from 'playwright-core'
import {beginGuide} from './guide-capture.mjs'

const output=resolve(process.env.STUDY||join(homedir(),'Documents/SkillStudioDev/fighter/guide-'+Date.now()))
await mkdir(output,{recursive:true});console.log(output)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist']})
const page=await browser.newPage({viewport:{width:1440,height:992},acceptDownloads:true})
page.on('dialog',d=>d.accept())
const button=name=>page.getByRole('button',{name,exact:true})
const label=name=>page.getByLabel(name,{exact:true})
const project=()=>page.evaluate(()=>window.review.state().data.project)
let recording
try{
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?graph&review')
  await page.waitForFunction(()=>window.review?.state().ready,undefined,{timeout:90000})
  assert.equal((await project()).skills.length,0)
  recording=await beginGuide(page,output)
  const {chapter,click}=recording
  const press=name=>click(button(name))
  await chapter(1,'说想怎么打','先写前两下，点「生成蓝图」。空工程会自动预览贴身站位。')
  await click(label('蓝图描述'))
  for(const c of '普攻接重击'){await page.keyboard.insertText(c);await delay(175)}
  await delay(650);await press('生成蓝图')
  await page.waitForFunction(()=>window.review.state().data.project.skills.length===2)
  await delay(2400)
  await chapter(2,'接一记普攻','选中重击，再点「接普攻」。接在中间也能保留后面的动作。')
  await click(page.locator('[data-cue="2"] .cueHead strong'))
  await delay(450);await press('接普攻');await delay(2900)
  assert.deepEqual((await project()).skills.map(s=>s.melee.kind),['basic','heavy','basic'])
  await chapter(3,'让重击晚一点','把第一段的「接招」从 0.49 改成 0.63 秒，听听两下之间的停顿。')
  await click(label('第1段接招'))
  await page.keyboard.press('Control+a')
  await page.keyboard.type('0.63',{delay:220})
  await page.keyboard.press('Enter');await delay(2900)
  assert.equal((await project()).skills[0].melee.chain,.63)
  await chapter(4,'回到原来的节奏','点「退一步」，再点「试放整图」。右下角可放弃或采用这版。')
  await press('退一步');await delay(420);await press('试放整图');await delay(2900)
  assert.equal((await project()).skills[0].melee.chain,.49)
  await chapter(5,'保留可编辑的连招','点「采用」再保存，工程会记住动作、接招时机和连线。')
  await press('采用')
  const dl=page.waitForEvent('download')
  await press('保存')
  const file=join(output,'combo.skillproject')
  await (await dl).saveAs(file)
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),await project())
  await delay(800);await press('新建空工程');await delay(600)
  await chapter(6,'试试战士连招','选第二个例子。上挑命中时才击飞，等对手落地再接强化普攻。')
  await press('演出')
  await press('突进挑飞，落地接强化普攻')
  await delay(3800)
  const doc=await project()
  assert.ok(doc.graph.edges.some(e=>doc.graph.behaviors[e.from]?.kind==='launch'&&e.when==='finish'))
  const result=await recording.finish()
  await writeFile(join(output,'guide.json'),JSON.stringify(result,null,2))
  console.log(result.movie,result.frames,result.seconds)
}catch(e){
  await page.screenshot({path:join(output,'failure.jpg')})
  await recording?.finish().catch(()=>{})
  throw e
}finally{await browser.close()}
