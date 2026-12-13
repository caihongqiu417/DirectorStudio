/** Start in an empty workbench. MAP_REPORTS must be fresh. RECORD=1
 * records the UI at wall clock speed. No imported fixture or model calls. */
import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {base} from './driver.mjs'
import {compile} from '../dist/sdk/index.js'
import {constraintsSchema,verifyPassage} from '../dist/sdk/landform/index.js'
import {log,file,page,browser,snap,errors,btn,click,ready,shot,preview,decide,
  save,open,hide,finish,startFilm,video} from './flora-tools.mjs'

const rev=async()=>Number(await page.locator('.app').getAttribute('data-rev'))
const choices=page.locator('.alternatives button[aria-pressed]')
const panel=page.locator('.ideaStats')
const ink=log.ink=[[-36,8],[-19,-8],[2,-14],[17,-7],[34,5]]
log.rounds=[]
async function draw(world,prefix){
  await hide()
  if(await btn('清除笔迹').isVisible())await click('清除笔迹')
  await click('从上看')
  await click('画线  P')
  await page.waitForTimeout(320)
  const r=await page.getByLabel('三维视口').boundingBox()
  const scale=Math.min(r.width,r.height)/(world.terrain.span*1.06)
  const xy=([x,z])=>[r.x+r.width/2+x*scale,r.y+r.height/2+z*scale]
  await page.mouse.move(...xy(ink[0]))
  await page.mouse.down()
  for(let k=1;k<ink.length;k++){
    const [x,y]=xy(ink[k-1]),[a,b]=xy(ink[k])
    for(let i=1;i<=6;i++){
      await page.mouse.move(x+(a-x)*i/6,y+(b-y)*i/6)
      await page.waitForTimeout(video?32:16)
    }
  }
  await page.mouse.up()
  await btn('比较走法').waitFor({timeout:8500})
  await shot(prefix+'-ink')
}
function number(text,rule){
  const m=text.match(rule)
  assert.ok(m,'未找到数值 '+text)
  return Number(m[1])
}
async function select(i,revision){
  if(await choices.count()){
    const button=choices.nth(i)
    if(await button.getAttribute('aria-pressed')!=='true'){
      const previous=await page.locator('[data-review]').getAttribute('data-review')
      await button.click()
      await preview()
      assert.notEqual(await page.locator('[data-review]').getAttribute('data-review'),previous)
    }
    assert.equal(await button.getAttribute('aria-pressed'),'true')
  }
  const text=await panel.innerText()
  const title=await choices.count()?await choices.nth(i).getAttribute('title'):''
  assert.equal(await rev(),revision)
  assert.ok(await btn('保存工程 Ctrl+S').isDisabled())
  return {index:i+1,title,text,lengthM:number(title||text,/(?:·|全长)\s*([\d.]+)\s*米/),
    gradePercent:number(text,/最陡\s*([\d.]+)%/),earthM3:number(text,/挖填\s*([\d.]+)/),
    deviationM:number(text,/离笔迹最远\s*([\d.]+)/)}
}
async function compare(world,prefix,approve=false){
  const revision=await rev(),round={prefix,revision,options:[]}
  log.rounds.push(round)
  await draw(world,prefix)
  await click('比较走法')
  await preview()
  await panel.waitFor()
  const count=Math.max(1,await choices.count())
  for(let i=0;i<count;i++){
    const option=await select(i,revision)
    assert.ok(option.lengthM>0&&option.gradePercent<=18)
    round.options.push(option)
    await shot(prefix+'-option-'+(i+1))
  }
  // Prefer a gentle option near the stroke, using only the displayed measurements.
  const near=round.options.filter(o=>o.deviationM<=10)
  const chosen=(near.length?near:[...round.options]).sort((a,b)=>a.gradePercent-b.gradePercent||a.lengthM-b.lengthM)[0]
  round.selected=chosen
  assert.deepEqual(await select(chosen.index-1,revision),chosen)
  await shot(prefix+'-chosen')
  await click('对照原版')
  await btn('返回预览').waitFor()
  await preview()
  assert.ok(await btn('确认写入').isDisabled())
  assert.equal(await rev(),revision)
  await shot(prefix+'-original')
  await click('返回预览')
  await panel.waitFor()
  await preview()
  assert.deepEqual(await select(chosen.index-1,revision),chosen)
  await shot(prefix+'-returned')
  await decide(approve)
  assert.equal(await rev(),revision+Number(approve))
  const doc=await save(prefix+(approve?'-confirmed':'-discarded'))
  if(!approve){assert.deepEqual(doc,world);return}
  assert.deepEqual({...doc,nodes:[]},world)
  assert.equal(doc.nodes.length,1)
  const [road]=doc.nodes
  assert.equal(road.body.kind,'path')
  assert.ok(road.visible&&!road.locked)
  const {points,...metrics}=verifyPassage(compile(doc),road.id,constraintsSchema.parse({}))
  round.checked={...metrics,first:points[0],last:points.at(-1),name:road.name}
  assert.ok(Math.abs(metrics.lengthM-chosen.lengthM)<=.051)
  assert.ok(Math.abs(metrics.maxGrade*100-chosen.gradePercent)<=.051)
  assert.ok(metrics.forwardErrorM<1e-5&&metrics.reverseErrorM<1e-5)
  for(const i of [0,-1]){
    const [x,,z]=points.at(i),[a,b]=ink.at(i)
    assert.ok(Math.hypot(x-a,z-b)<.35,'路线端点应仍在落笔处')
  }
  await shot(prefix+'-approved')
  await open(file(prefix+'-confirmed.zaojing'))
  assert.deepEqual(await save('reopened'),doc)
  await hide();await click('自由看');await click('聚焦 F')
  await shot('05-reopened')
}
try{
  await page.goto(base)
  await ready()
  if(video)await startFilm()
  await shot('00-empty')
  const blank=await save('empty')
  assert.equal(blank.nodes.length+blank.assets.length+blank.boards.length,0)
  await compare(blank,'01-flat')
  if(await btn('清除笔迹').isVisible())await click('清除笔迹')
  await click('自由看')
  await click('环境设置')
  await page.locator('.inspector label.field').filter({hasText:'地貌'}).locator('select').selectOption('hills')
  await page.locator('.inspector label.field').filter({hasText:'高差'}).locator('input[type=number]').fill('10')
  await click('预览环境')
  await preview()
  await shot('02-terrain')
  await decide()
  await hide()
  const hills=await save('hills')
  assert.deepEqual(hills,{...blank,terrain:{...blank.terrain,form:'hills',relief:10}})
  await compare(hills,'03-hills')
  await compare(hills,'04-redrawn',true)
  assert.ok(log.rounds.every(r=>r.options.length>=2),'应有不同方案可切换')
  assert.ok(log.rounds[1].options.some(o=>o.earthM3>0&&o.gradePercent>0))
  assert.equal(log.calls.length,0)
  assert.deepEqual(errors,[])
  log.pass=true
}catch(e){
  log.error=String(e)
  await snap('error').catch(()=>{})
  throw e
}finally{
  await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2))
  try{await finish()}finally{await browser.close()}
}
