import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {join,resolve} from 'node:path'
import {mkdir,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
const base='http://127.0.0.1:'+(process.env.SKILL_PORT||48937)
const out=resolve(process.env.STUDY||join(homedir(),'Documents','SkillStudioDev','host-ui-'+Date.now()))
await mkdir(out,{recursive:true})
console.log(out)
const request=(url,body)=>fetch(base+url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--use-angle=d3d11','--ignore-gpu-blocklist']})
const page=await browser.newPage({viewport:{width:1500,height:940}})
page.setDefaultTimeout(20000)
const errors=[]
page.on('pageerror',e=>errors.push(String(e)))
const click=name=>page.getByRole('button',{name,exact:true}).click()
const read=()=>page.evaluate(()=>window.review.state())
const ready=()=>page.waitForFunction(()=>window.review?.state().ready)
const shot=async(name)=>{await page.waitForTimeout(350);await page.screenshot({path:join(out,name+'.png')})}
const slider=async(name,x)=>{
  await page.getByRole('slider',{name,exact:true}).evaluate((el,x)=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,x.toString())
    el.dispatchEvent(new Event('input',{bubbles:true}))
  },x)
}
try{
  const session=await (await request('/api/sessions',{})).json()
  const url='/api/sessions/'+session.id
  const poll=async()=>await fetch(base+url).then(r=>r.json())
  // Keep a real server session, but prevent a long model call during repeatable input tests.
  await page.route('**/api/status',route=>route.fulfill({json:{app:'skillstudio'}}))
  await page.goto(session.url+'&review')
  await ready()
  assert.equal((await poll()).ready,false)
  await page.getByLabel('技能描述').fill('跃起放出两枚粉色螺旋镂空的九片花瓣，飞向地面，扩散三米')
  await click('生成')
  await slider('作品帧',38)
  const draft=(await read()).data.skill
  assert.equal(draft.form.count,9)
  assert.equal(draft.action,'leap')
  assert.equal(draft.count,2)
  assert.equal((await poll()).project.skills.length,0)
  await shot('01-generated')
  await click('采用')
  await click('动作')
  await page.getByLabel('导入人形动作').setInputFiles('public/actors/mage.glb')
  const clip=page.getByLabel('动作片段')
  await clip.waitFor()
  await clip.selectOption({label:'Spellcast_Raise'})
  await slider('动作速度',1.2);await slider('从原片',.1);await slider('作品帧',24)
  await shot('02-motion')
  await click('采用')
  await click('回传宿主')
  await page.getByText('已回传').waitFor()
  const result=await poll()
  assert.equal(result.ready,true)
  const skill=result.project.skills[0]
  assert.equal(skill.animation.speed,1.2)
  assert.equal(skill.animation.start,.1)
  assert.equal((await request(url,result.project)).status,409)
  await fetch(base+url,{method:'DELETE'})
  assert.equal((await fetch(base+url)).status,404)
  const next=await (await request('/api/sessions',result.project)).json()
  await page.goto(next.url+'&review')
  await ready()
  assert.deepEqual((await read()).data.project,result.project)
  await slider('作品帧',38)
  await shot('03-reloaded')
  await writeFile(join(out,'custom.skillproject'),JSON.stringify(result.project))
  await fetch(base+'/api/sessions/'+next.id,{method:'DELETE'})
  await page.goto(base+'/?review')
  await ready()
  assert.equal((await read()).data.project.skills.length,0)
  assert.deepEqual(errors,[])
  console.log('Host bridge and local project isolation, shape creation, animation GLB, trim, speed, return and reopen passed')
}catch(e){await shot('failure');console.log(await page.locator('body').innerText(),errors);throw e}
finally{await browser.close()}
