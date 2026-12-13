import {chromium} from 'playwright-core'
import {existsSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {unzipSync,strFromU8} from 'fflate'
import assert from 'node:assert/strict'

const root=process.env.LANDFORM_DIR
const dir=join(root,process.argv[3]??'review')
mkdirSync(dir)
const exe=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)
const browser=await chromium.launch({headless:true,executablePath:exe,
  args:['--disable-gpu','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
const context=await browser.newContext({viewport:{width:1540,height:980},acceptDownloads:true})
const page=await context.newPage()
const errors=[],trace=[]
page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
const video=await context.newCDPSession(page)
const stamps=[]
video.on('Page.screencastFrame',({metadata,data,sessionId})=>{
  const filename='f'+stamps.length+'.jpg'
  writeFileSync(join(dir,filename),Buffer.from(data,'base64'))
  stamps.push({filename,t:metadata.timestamp})
  video.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
})
const delay=ms=>page.waitForTimeout(ms)
const click=async id=>{await page.locator('#'+id).click();await delay(320)}
async function snap(key){
  await delay(420)
  await page.screenshot({path:join(dir,key+'.png')})
  trace.push({key,seconds:stamps.length?stamps.at(-1).t-stamps[0].t:null,
    status:await page.locator('#feedback').innerText(),list:await page.locator('#list').innerText(),walk:await page.locator('#progress').innerText()})
  console.log(key,trace.at(-1).status)
}
async function line(points,span){
  const {x,y,width,height}=await page.locator('canvas').boundingBox()
  for(const [i,[a,b]] of points.entries()){
    await page.mouse.move(x+width*(.5+a/span),y+height*(.5+b/span),{steps:i?12:1})
    if(i===0)await page.mouse.down()
  }
  await page.mouse.up()
  await delay(300)
}
async function save(name){
  const download=page.waitForEvent('download',{timeout:8000})
  await click('save')
  await (await download).saveAs(join(dir,name+'.zaojing'))
  return JSON.parse(strFromU8(unzipSync(readFileSync(join(dir,name+'.zaojing')))['world.json']))
}
async function load(path){
  await page.locator('#file').setInputFiles(path)
  await page.locator('#feedback').filter({hasText:'已打开'}).waitFor({timeout:6000})
  await delay(300)
}
async function solve(kind){
  await click('plan')
  if(await page.locator('#approve').isDisabled()){
    await snap('failure')
    throw Error(await page.locator('#issues').innerText())
  }
  const match=page.locator('#list [data-kind='+kind+']').first()
  if(await match.count())await match.click()
  else throw Error('缺少 '+kind+' '+await page.locator('#list').innerText())
}
async function record(){
  await video.send('Page.startScreencast',{format:'jpeg',quality:89,maxWidth:1540,maxHeight:980,everyNthFrame:1})
  await page.goto(pathToFileURL(join(root,'山路试画.html')).href)
  await snap('01-empty')
  await page.selectOption('#form','hills')
  await page.fill('#span','96')
  await page.fill('#relief','8')
  await click('terrain')
  await snap('02-relief')
  await click('approve')
  await page.fill('#width','4')
  await click('river')
  await line([[-30,16],[0,10],[40,20]],96)
  await click('approve')
  await page.fill('#width','2.4')
  await line([[24,-8],[-10,-16],[-28,-8]],96)
  await click('area')
  await line([[-38,-33],[38,-33],[38,13],[-38,13],[-38,-33]],96)
  await page.fill('#question','从这里慢慢爬上去，别把河填了')
  assert.equal(await page.inputValue('#rank'),'gentle')
  await snap('03-stroke')
  await solve('switchback')
  assert.match(await page.locator('#detail').innerText(),/终点比起点高/)
  await snap('04-options')
  assert.ok(await page.isDisabled('#save'))
  await click('compare')
  assert.ok(await page.isDisabled('#approve'))
  await snap('05-before')
  await click('compare')
  await click('side')
  await snap('06-side')
  await click('back')
  await snap('07-back')
  await click('top')
  await click('discard')
  const dropped=await save('discarded')
  assert.deepEqual(dropped.nodes.map(n=>n.body.use),['river'])
  await solve('bridge')
  await snap('08-bridge')
  await page.locator('#list [data-kind=switchback]').first().click()
  await click('side')
  await click('play')
  await page.locator('#progress').filter({hasText:'已抵达'}).waitFor({timeout:120000})
  await snap('09-arrived')
  await click('approve')
  const saved=await save('hills')
  assert.equal(saved.nodes.length,2)
  await click('undo')
  await click('approve')
  await click('redo')
  await click('approve')
  assert.deepEqual(await save('redo'),saved)
  await load(join(dir,'hills.zaojing'))
  assert.deepEqual(await save('reopened'),saved)
  await snap('10-restored')
  await click('top')
  await load(process.argv[2])
  await snap('11-port')
  await page.fill('#grade','18')
  await page.check('#xyz')
  await line([[-49,-25],[-45,0],[-49,26]],120)
  await solve('grade')
  await snap('12-port-way')
  await click('approve')
  const first=await save('port')
  const oldId=first.nodes.at(-1).id
  await page.selectOption('#roads',oldId)
  await line([[-49,-25],[-51,3],[-49,26]],120)
  await solve('grade')
  await snap('13-port-edit')
  await click('approve')
  const second=await save('port-edit')
  assert.equal(second.nodes.at(-1).id,oldId)
  assert.deepEqual(second.nodes.slice(0,-1),first.nodes.slice(0,-1))
  assert.notDeepEqual(second.nodes.at(-1),first.nodes.at(-1))
  await load(join(dir,'port-edit.zaojing'))
  assert.deepEqual(await save('port-restored'),second)
  await snap('14-port-restored')
  assert.deepEqual(errors,[])
}
let passed=false
try{
  await record()
  passed=true
}finally{
  if(!passed)await snap('failed').catch(()=>{})
  await video.send('Page.stopScreencast')
  await browser.close()
  writeFileSync(join(dir,'trace.json'),JSON.stringify({passed,errors,trace,stamps},null,2))
}
console.log('已录制 '+stamps.length+' 个视口帧')
