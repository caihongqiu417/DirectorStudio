/** Recheck a confirmed bridge obstruction with explicit Y and a pointer drag. */
import { start, base } from './driver.mjs'
import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { strFromU8, unzipSync } from 'fflate'

const root=process.env.EDIT_REPORTS||join(tmpdir(),'Zaojing-dev','reports','play-edit')
const dir=join(root,'drag')
await mkdir(dir,{recursive:true})
const file=join(root,'leap','blocked.zaojing')
const decode=async path=>JSON.parse(strFromU8(unzipSync(await readFile(path))['world.json']))
const initial=await decode(file)
const post=initial.nodes.at(-1)
const {browser,page,errors}=await start(1366,840)
page.setDefaultTimeout(16000)
const blocked=[]
await page.route('**/api/**',r=>{
  const p=new URL(r.request().url()).pathname
  if(p==='/api/status'&&r.request().method()==='GET')return r.continue()
  blocked.push(p)
  return r.abort()
})
const btn=name=>page.getByRole('button',{name,exact:true})
const click=name=>btn(name).click()
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:60000})
const snap=name=>page.screenshot({path:join(dir,name+'.jpg'),quality:92})
async function review(name,approve=true){
  const r=page.locator('[data-review]')
  await r.waitFor()
  await ready()
  await snap(name)
  assert.ok(await btn('保存工程 Ctrl+S').isDisabled())
  await click(approve?'确认写入':'放弃预览')
  await r.waitFor({state:'detached'})
  await ready()
}
async function save(name){
  const [event]=await Promise.all([page.waitForEvent('download'),click('保存工程 Ctrl+S')])
  const path=join(dir,name+'.zaojing')
  await event.saveAs(path)
  await ready()
  return decode(path)
}
try{
  await page.goto(base)
  await ready()
  await page.locator('input[aria-label="打开工程"]').setInputFiles(file)
  await review('00-open')
  await click('从上看')
  await click('我的物件')
  await page.locator('.leafTitle').filter({hasText:post.name}).click()
  await page.getByText('精确调整位置、方向和大小',{exact:true}).click()
  const fill=(axis,v)=>page.getByLabel('位置 · m'+axis).fill(String(v))
  await fill('X',-7)
  await fill('Z',-4)
  const hint=page.getByText(/移出路面后将落地/)
  assert.ok(await hint.isVisible())
  await fill('Y',2.75)
  assert.ok(!await hint.isVisible())
  await click('预览修改')
  await review('01-explicit')
  const raised=await save('explicit')
  assert.deepEqual(raised.nodes.at(-1).position,[-7,2.75,-4])
  await click('撤销 Ctrl+Z')
  await review('02-undo')
  assert.deepEqual(await save('undone'),initial)
  await click('收起右栏')
  const b=await page.locator('main>canvas').boundingBox()
  const scale=Math.min(b.width,b.height)/(initial.terrain.span*1.06)
  const point=(x,z)=>[b.x+b.width*.5+x*scale,b.y+b.height*.5+z*scale]
  async function drag(){
    await click('移动 G')
    await page.mouse.move(...point(post.position[0],post.position[2]))
    await page.mouse.down()
    await page.mouse.move(...point(-6.8,-4),{steps:14})
    await page.waitForTimeout(25)
    await page.mouse.move(...point(-7,-4))
    await page.mouse.up()
  }
  await drag()
  await review('03-discard',false)
  assert.deepEqual(await save('discarded'),initial)
  await drag()
  await review('04-drag')
  const moved=await save('drag')
  const node=moved.nodes.at(-1),[x,y,z]=node.position
  assert.deepEqual(moved.nodes.slice(0,-1),initial.nodes.slice(0,-1))
  assert.equal(node.id,post.id)
  assert.equal(y,0)
  assert.ok(Math.hypot(x+7,z+4)<.25)
  assert.deepEqual(blocked,[])
  assert.deepEqual(errors,[])
  const report={original:post.position,explicit:raised.nodes.at(-1).position,undo:true,discard:true,
    actual:node.position,target:[-7,0,-4],modelRequests:blocked,errors}
  await writeFile(join(dir,'result.json'),JSON.stringify(report,null,2)+'\n')
  console.log(report)
}catch(e){
  await snap('failure')
  throw e
}finally{await browser.close()}
