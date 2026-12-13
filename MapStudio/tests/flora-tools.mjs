/** No editor hooks. All authoring and retrieval via visible controls and downloads. */
import {start,reports,base} from './driver.mjs'
import {readFile,writeFile,access} from 'node:fs/promises'
import {join} from 'node:path'
import {strFromU8,unzipSync} from 'fflate'
import {readWorld,readExchange,compile} from '../dist/sdk/index.js'
import {record} from './record.mjs'
import assert from 'node:assert/strict'

const video=process.env.RECORD==='1',src=process.argv[2]
const read=async path=>readWorld(JSON.parse(strFromU8(unzipSync(await readFile(path))['world.json'])))
const log={steps:[],calls:[],src},file=key=>join(reports,key)
assert.ok(!await access(file('trace.json')).then(()=>true,()=>false),'Use a fresh MAP_REPORTS folder')
const {page,browser,snap,errors}=await start(1600,900)
page.on('response',async r=>{if(r.url()===base+'/api/chat')log.calls.push(await r.json())})
const btn=name=>page.getByRole('button',{name,exact:true}).first()
const click=async name=>{await btn(name).click({timeout:12500});if(video)await page.waitForTimeout(170)}
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:120000})
const revision=()=>page.locator('.app').getAttribute('data-rev')
const step=async name=>{
  console.log(name)
  log.steps.push({name,at:Date.now(),rev:await revision()})
}
const shot=async name=>{await ready();await page.waitForTimeout(video?570:290);await snap(name);await step(name)}
const preview=async()=>{
  await page.locator('[data-review],.notification.error').first().waitFor({timeout:140000})
  await ready()
  if(await page.locator('.notification.error').isVisible())throw Error(await page.locator('.notification.error').innerText())
  assert.ok(await btn('保存工程 Ctrl+S').isDisabled())
  return (await page.locator('[data-review]').first().innerText()).replaceAll('\n',' ')
}
async function decide(yes=true){
  const old=await revision()
  await step((yes?'确认 ':'放弃 ')+await preview())
  await click(yes?'确认写入':'放弃预览')
  await page.locator('[data-review]').waitFor({state:'detached'})
  await ready()
  if(!yes)assert.equal(old,await revision())
}
const down=async(name,button='保存工程 Ctrl+S')=>{
  const [dl]=await Promise.all([page.waitForEvent('download',{timeout:150000}),click(button)])
  await dl.saveAs(file(name));await ready();return file(name)
}
const save=async name=>read(await down(name+'.zaojing'))
const open=async path=>{
  await page.locator('[aria-label="打开工程"][type=file]').setInputFiles(path)
  await decide()
}
const speak=async (scope,text,shotName)=>{
  const old=await revision()
  await page.getByLabel('这次改什么').selectOption(scope)
  await page.getByLabel('场景指令').fill(text)
  if(video)await page.waitForTimeout(670)
  await click('生成预览')
  await preview()
  assert.equal(await revision(),old)
  if(shotName)await shot(shotName)
  await decide()
}
const hide=async()=>{for(const side of ['右','左'])if(await btn('收起'+side+'栏').isVisible())await click('收起'+side+'栏')}
async function draw(points,tool='圈选  L'){
  await hide()
  await click('从上看')
  await click(tool)
  await click('绘制地表')
  await page.waitForTimeout(320)
  const rect=await page.getByLabel('三维视口').boundingBox()
  const u=Math.min(rect.width,rect.height)/1.06
  const xy=([x,z])=>[rect.x+rect.width/2+u*x,rect.y+rect.height/2+u*z]
  await page.mouse.move(...xy(points[0]))
  await page.mouse.down()
  for(let k=1;k<points.length;k++){
    const [x,y]=xy(points[k-1]),[a,b]=xy(points[k])
    for(let i=1;i<=4;i++){
      await page.mouse.move(x+(a-x)*i/4,y+(b-y)*i/4)
      await page.waitForTimeout(video?21:12)
    }
  }
  await page.mouse.up()
  await btn('种花草').waitFor({timeout:6500})
}
let stop
const finish=async()=>{if(stop){const s=stop;stop=undefined;await s()}}
const capture=async(name,cam,bookmark=false)=>{
  await hide();await click('自由看')
  if(!await btn('视角').isVisible())await click('环境设置')
  await click('视角');await click('调节机位')
  for(const [key,values] of [['镜头位置 · m',cam[0]],['注视点 · m',cam[1]]])for(let i=0;i<3;i++)
    await page.getByLabel(key+'XYZ'[i],{exact:true}).fill(String(values[i]))
  await page.getByLabel('视场角值',{exact:true}).fill(String(cam[2]))
  await click('取景预览')
  if(bookmark){
    await page.getByPlaceholder('机位名称').fill(bookmark)
    await click('保存当前机位');await decide()
  }
  await hide();await shot(name)
  await click('导出');await down(name+'.png','视口图片')
}
const plants=(doc,id)=>compile(doc).objects.filter(n=>n.sourceId===id)
const startFilm=async(name='editing')=>{stop=await record(page,reports,name)}
export {read,log,file,page,browser,snap,errors,btn,click,ready,step,shot,preview,decide,down,save,open,speak,hide,draw,finish,capture,plants,startFilm,video,src}
