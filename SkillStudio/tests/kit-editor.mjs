import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'

const dir=process.env.STUDY||join(homedir(),'Documents','SkillStudioDev','kit-'+Date.now())
await mkdir(dir,{recursive:true})
console.log(dir)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--use-angle=d3d11','--ignore-gpu-blocklist']})
const page=await browser.newPage({viewport:{width:1536,height:940},acceptDownloads:true})
const errors=[]
page.on('pageerror',e=>errors.push(String(e)))
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const ready=()=>page.waitForFunction(()=>window.review?.state().ready)
const currently=()=>page.evaluate(()=>window.review.state())
const seek=async n=>{
  await page.getByLabel('作品帧').evaluate((el,n)=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,n.toString());el.dispatchEvent(new Event('input',{bubbles:true}))
  },n)
  await page.waitForFunction(x=>Math.round(window.review.state().data.time*30)===x,n)
}
const snap=async name=>{await page.waitForTimeout(230);await page.screenshot({path:join(dir,name+'.png')})}
try{
  await page.route('**/api/status',route=>route.fulfill({json:{app:'skillstudio'}}))
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48937)+'/?review')
  await ready()
  await click('冰蝶追踪');await click('采用')
  await click('动作')
  await page.getByLabel('动作描述').fill('右手挥手')
  await click('制作动作')
  await page.getByLabel('动作片段').waitFor({timeout:90000})
  await seek(23);await snap('01-model')
  await click('采用')
  const one=(await currently()).data.skill
  assert.ok(one.animation)
  await page.getByLabel('技能描述').fill('双手凝聚一颗紫色灵珠，环绕自己并加速')
  await click('另生成一招');await click('采用')
  const two=(await currently()).data.skill
  assert.equal(two.target,'self')
  await page.locator('.skillTile').first().click();await click('规则')
  await page.getByLabel('下一招').selectOption(two.id)
  await page.getByLabel('被动触发，不打断动作').check()
  await click('采用')
  await click('收起面板')
  await seek(97);await snap('02-linked')
  const snapshot=await currently()
  assert.ok(snapshot.frame.statuses.some(s=>s.target===1&&s.effect==='haste'))
  assert.ok(snapshot.frame.statuses.some(s=>s.target!==1&&s.effect==='freeze'))
  await writeFile(join(dir,'linked.skillproject'),JSON.stringify(snapshot.data.project,null,2))
  await page.reload();await ready()
  await seek(97)
  assert.deepEqual((await currently()).frame.statuses,snapshot.frame.statuses)
  assert.deepEqual(errors,[])
  console.log('Local motion model, two linked abilities, simultaneous buffs, save and restoration passed')
}catch(e){await snap('failure');console.log(await page.locator('body').innerText(),errors);throw e}
finally{await browser.close()}
