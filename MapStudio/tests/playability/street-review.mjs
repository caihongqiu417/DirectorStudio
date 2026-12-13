import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {chromium} from 'playwright-core'
import {unzipSync,strFromU8} from 'fflate'
import {start} from './serve.mjs'
import {capture} from './capture.mjs'

const [mode,source,reference]=process.argv.slice(2)
assert.ok(['before','after','connect'].includes(mode)&&source,'请提供 before|after 和示例文件，或 connect 和旧工程。')
const root=resolve(process.env.PLAY_REVIEW||join(homedir(),'Documents','ZaojingReview','street-1213-player'))
await mkdir(root,{recursive:true})
const dir=await mkdtemp(join(root,mode+'-'))
console.log(dir)
const data=mode==='before'?await readFile(resolve(source)):null
const prior=reference&&JSON.parse(await readFile(join(reference,'review.json'),'utf8'))
const external=process.env.PLAY_URL&&new URL(process.env.PLAY_URL)
if(external)assert.ok(external.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(external.hostname))
const host=external?{url:external.href,close(){}}:await start()
const args=['--use-angle=swiftshader','--use-gl=angle','--enable-unsafe-swiftshader']
const executablePath=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
const browser=await chromium.launch({headless:true,executablePath,args})
const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,acceptDownloads:true})
page.setDefaultTimeout(240000)
const shots=[],errors=[],outside=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/*',route=>{
  const url=route.request().url()
  if(data&&url===host.url+'walk-example.json')return route.fulfill({contentType:'application/json',body:data})
  if(url.startsWith(host.url)&&!url.includes('/api/')||url.startsWith('blob:')||url.startsWith('data:'))return route.continue()
  outside.push(url);return route.abort()
})
const canvas=page.getByLabel('三维场景',{exact:true})
const btn=name=>page.getByRole('button',{name,exact:true})
const click=name=>btn(name).click()
const ready=()=>page.locator('canvas[data-ready=true]').waitFor()
const ended=state=>page.locator(`.pl-trip[data-travel=${state}]`).waitFor()
const state=()=>canvas.evaluate(c=>({camera:JSON.parse(c.dataset.camera),feet:JSON.parse(c.dataset.feet||'null'),
  render:c.dataset.renderPath,travel:c.dataset.travel,message:document.querySelector('.pl-trip-text').textContent}))
const json=async(name,value)=>writeFile(join(dir,name),JSON.stringify(value,null,2))
let video,gpu
async function save(name,file){
  const download=page.waitForEvent('download');await click(name)
  await(await download).saveAs(join(dir,file))
}
async function open(name,file){
  const chooser=page.waitForEvent('filechooser');await click(name);await(await chooser).setFiles(file)
}
async function readWorld(file){return JSON.parse(strFromU8(unzipSync(await readFile(file))['world.json']))}
async function report(name){
  await click('测量详情');await save('下载规则与结果',name+'.json');await click('收起详情')
  return JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))
}
async function shot(name){
  await ready();await page.mouse.move(2,2)
  await canvas.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  const picture=await page.screenshot({path:join(dir,name+'.png')})
  const flat=await page.evaluate(async src=>{
    const image=new Image();image.src='data:image/png;base64,'+src;await image.decode()
    const sampler=document.createElement('canvas');sampler.width=64;sampler.height=40
    const ctx=sampler.getContext('2d');ctx.drawImage(image,100,100,1240,660,0,0,64,40)
    const pixels=ctx.getImageData(0,0,64,40).data,colors=new Map()
    for(let i=0;i<pixels.length;i+=4){const rgb=(pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2];colors.set(rgb,(colors.get(rgb)||0)+1)}
    return Math.max(...colors.values())/(64*40)
  },picture.toString('base64'))
  assert.ok(flat<.8,'视口中央底图丢失 '+name)
  const s={name,flat,...await state()};shots.push(s)
  console.log(name,s.render,s.travel,s.feet)
  await json('shots.json',shots)
  return s
}
async function overview(){
  await click('聚焦两点')
  await page.mouse.move(700,350);await page.mouse.down();await page.mouse.move(700,451,{steps:8});await page.mouse.up()
  await page.mouse.wheel(0,1470)
  await canvas.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
}
async function districtView(){
  await page.mouse.wheel(0,1520)
  await canvas.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  await shot('05-district')
}
function compareCameras(){
  if(!prior)return []
  const names=['02-blocked','03-close','05-overview']
  if(prior.shots.some(s=>s.name==='05-district'))names.push('05-district')
  return names.map(name=>{
    const a=prior.shots.find(s=>s.name===name).camera,b=shots.find(s=>s.name===name).camera
    // The automatic far clip scales with map span. Keep it in the record.
    // The three rows used to project the image (x, y, w) must still match.
    for(const key of ['eye','target','up','fov','near','aspect'])assert.deepEqual(a[key],b[key])
    const maxError=Math.max(...a.viewProjection.map((v,i)=>i%4===2?0:Math.abs(v-b.viewProjection[i])))
    const depthError=Math.max(...a.viewProjection.map((v,i)=>Math.abs(v-b.viewProjection[i])))
    return {name,maxError,depthError,far:[a.far,b.far]}
  })
}
async function worldClick(point){
  const pixel=await canvas.evaluate((c,[x,y,z])=>{
    const m=JSON.parse(c.dataset.camera).viewProjection,rect=c.getBoundingClientRect()
    const w=m[3]*x+m[7]*y+m[11]*z+m[15]
    const u=rect.left+rect.width*(.5+(m[0]*x+m[4]*y+m[8]*z+m[12])/(2*w))
    const v=rect.top+rect.height*(.5-(m[1]*x+m[5]*y+m[9]*z+m[13])/(2*w))
    return {x:u,y:v,visible:w>0&&document.elementFromPoint(u,v)===c}
  },point)
  assert.ok(pixel.visible,'落点必须在视口内')
  await page.mouse.click(pixel.x,pixel.y)
}
async function connect(){
  const original=await readWorld(source)
  await open('打开工程',source)
  await click('确认打开')
  await shot('00-original')
  const house=original.nodes.find(n=>n.id==='hall')
  const [x,y,z]=house.position
  const choose=async(name,p)=>{
    await click('地图工具')
    await click(name)
    await worldClick(p)
    await btn('确认修改').waitFor()
    assert.ok(await btn('保存工程').isDisabled())
  }
  const stop=await capture(page,dir)
  const front=[x,y+house.body.floorHeight,z]
  await choose('连接街道',front)
  await shot('01-entrance')
  await click('对照原版')
  await shot('02-comparison')
  await click('放弃')
  await save('保存工程','discarded.zaojing')
  assert.deepEqual(await readWorld(join(dir,'discarded.zaojing')),original)
  await ready()
  await choose('连接街道',front)
  await click('确认修改')
  await shot('03-connected')
  await save('保存工程','connected.zaojing')
  const connected=await readWorld(join(dir,'connected.zaojing'))
  assert.equal(connected.nodes.length,original.nodes.length+1)
  assert.equal(connected.nodes.find(n=>n.id===house.id).body.entry,'front')
  assert.ok(connected.nodes.some(n=>n.body.door?.building===house.id))
  await choose('抬起缓坡',[0,0,8])
  await shot('04-hill')
  await click('确认修改')
  await save('保存工程','hill.zaojing')
  const raised=await readWorld(join(dir,'hill.zaojing'))
  const additions=raised.nodes.filter(n=>!connected.nodes.some(o=>n.id===o.id))
  assert.equal(additions.length,1)
  assert.equal(additions[0].body.mode,'raise')
  await open('打开工程',join(dir,'hill.zaojing'))
  await click('确认打开')
  await shot('05-reopened')
  await save('保存工程','reopened.zaojing')
  assert.deepEqual(await readWorld(join(dir,'reopened.zaojing')),raised)
  const v=await stop()
  video={fps:v.fps,duration:v.durationSeconds,sourceHz:v.sourceHz,frames:v.encodedFrames}
  return {building:house.id,added:additions,original:original.nodes.length,reopened:raised.nodes.length}
}
async function tour(){
  if(mode==='after'){
    const response=await page.request.get(host.url+'walk-example.json')
    assert.deepEqual(await response.json(),JSON.parse(await readFile(resolve(source),'utf8')))
  }
  const summary={}
  await click('体验街景');await btn('确认修改').waitFor();await ready()
  assert.ok(await btn('保存工程').isDisabled())
  await shot('01-preview');await click('确认修改');await ended('blocked')
  const first=await shot('02-blocked');await click('看挡路处');const close=await shot('03-close')
  if(mode==='after'){
    await click('碰撞');const debug=await shot('04-collision');assert.deepEqual(close.camera,debug.camera);await click('场景')
  }
  await overview();await shot('05-overview');await districtView();await save('保存工程','street.zaojing')
  const original=await readWorld(join(dir,'street.zaojing'));summary.nodes=original.nodes.length
  const comparisons=compareCameras();await json('camera-comparison.json',comparisons)
  if(mode==='after'){
    const stop=await capture(page,dir)
    await click('俯瞰街区');await shot('05-aerial')
    await click('聚焦两点');await click('直走一次');await ended('blocked');await click('绕过去');await ended('arrived');await shot('06-around')
    const streets=page.getByRole('checkbox',{name:'只沿街道和小路找路'})
    await click('测量详情');await streets.check()
    await btn('沿街走').waitFor()
    await save('下载规则与结果','streets.json')
    const route=JSON.parse(await readFile(join(dir,'streets.json'),'utf8')).report.routes[0].journey
    summary.roadLength=route.length
    await click('沿街走');await ended('walking')
    await shot('06-lanes')
    await ended('arrived')
    const arrival=await shot('06-return')
    assert.ok(Math.hypot(...arrival.feet.map((v,i)=>v-route.points.at(-1)[i]))<.01)
    await click('测量详情');await streets.uncheck();await btn('绕过去').waitFor();await click('收起详情')
    await click('聚焦两点')
    const fix=page.locator('.pl-trip').getByRole('button',{name:/预览移开/})
    await fix.click();await btn('确认修改').waitFor();assert.ok(await btn('保存工程').isDisabled())
    await click('直走一次');await ended('arrived');assert.deepEqual((await shot('07-repair')).camera,first.camera)
    await click('对照原版');assert.ok(await btn('确认修改').isDisabled());await click('直走一次');await ended('blocked');assert.deepEqual((await shot('08-compare')).camera,first.camera)
    await click('放弃');await save('保存工程','discarded.zaojing');assert.deepEqual(await readWorld(join(dir,'discarded.zaojing')),original)
    await fix.click();await click('确认修改');await click('直走一次');await ended('arrived');await shot('09-confirmed')
    await save('保存工程','cleared.zaojing');const accepted=await report('cleared')
    await page.goto(host.url+'?sceneCache=on');await ready();await open('打开工程',join(dir,'cleared.zaojing'));await click('确认打开')
    await click('测量详情');await open('载入规则复测',join(dir,'cleared.json'));await click('收起详情')
    await click('聚焦两点');await click('直走一次');await ended('arrived');assert.deepEqual((await shot('10-reopened')).camera,first.camera);assert.deepEqual((await report('reopened')).report,accepted.report)
    await click('测量详情');await streets.check();await btn('沿街走').waitFor()
    await save('下载规则与结果','streets-reopened.json')
    const revised=JSON.parse(await readFile(join(dir,'streets-reopened.json'),'utf8')).report.routes[0].journey
    assert.ok(revised.length<route.length)
    summary.reopenedRoadLength=revised.length
    await click('沿街走');await ended('arrived');await shot('11-shortcut')
    const v=await stop();video={fps:v.fps,duration:v.durationSeconds,sourceHz:v.sourceHz,frames:v.encodedFrames}
  }
  return summary
}
try{
  await page.goto(host.url+'?sceneCache=on');await ready()
  gpu=await canvas.evaluate(c=>{const gl=c.getContext('webgl2'),e=gl.getExtension('WEBGL_debug_renderer_info');return gl.getParameter(e.UNMASKED_RENDERER_WEBGL)})
  assert.match(gpu,/SwiftShader/i)
  const summary=await (mode==='connect'?connect():tour())
  const comparisons=compareCameras()
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[])
  await json('review.json',{mode,source:resolve(source),gpu,args,shots,video,comparisons,summary,errors,outside})
  assert.ok(comparisons.every(r=>r.maxError<.0001),'机位发生变化，请核对 camera-comparison.json')
  console.log('通过',dir)
}catch(e){await json('failure.json',{error:String(e),shots,errors,outside});await page.screenshot({path:join(dir,'failure.png')}).catch(()=>{});throw e}
finally{await browser.close();host.close()}
