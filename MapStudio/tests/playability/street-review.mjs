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
const data=mode==='connect'?null:await readFile(resolve(source))
const prior=reference&&JSON.parse(await readFile(join(reference,'review.json'),'utf8'))
const host=await start(),args=['--use-angle=swiftshader','--use-gl=angle','--enable-unsafe-swiftshader']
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
  await page.mouse.wheel(0,1150)
  await canvas.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
}
function compareCameras(){
  if(!prior)return []
  return ['02-blocked','03-close','05-overview'].map(name=>{
    const a=prior.shots.find(s=>s.name===name).camera,b=shots.find(s=>s.name===name).camera
    const maxError=Math.max(...a.viewProjection.map((v,i)=>Math.abs(v-b.viewProjection[i])))
    return {name,maxError}
  })
}
try{
  await page.goto(host.url+'?sceneCache=on');await ready()
  gpu=await canvas.evaluate(c=>{const gl=c.getContext('webgl2'),e=gl.getExtension('WEBGL_debug_renderer_info');return gl.getParameter(e.UNMASKED_RENDERER_WEBGL)})
  assert.match(gpu,/SwiftShader/i)
  let summary={}
  if(mode==='connect')throw Error('连接入口尚待集成')
  await click('体验街景');await btn('确认修改').waitFor();await ready()
  assert.ok(await btn('保存工程').isDisabled())
  await shot('01-preview');await click('确认修改');await ended('blocked')
  await shot('02-blocked');await click('看挡路处');const close=await shot('03-close')
  if(mode==='after'){
    await click('碰撞');const debug=await shot('04-collision');assert.deepEqual(close.camera,debug.camera);await click('场景')
  }
  await overview();await shot('05-overview');await save('保存工程','street.zaojing')
  const original=await readWorld(join(dir,'street.zaojing'));summary.nodes=original.nodes.length
  const comparisons=compareCameras();await json('camera-comparison.json',comparisons)
  if(mode==='after'){
    const stop=await capture(page,dir)
    await click('聚焦两点');await click('直走一次');await ended('blocked');await click('绕过去');await ended('arrived');await shot('06-around')
    const fix=page.locator('.pl-trip').getByRole('button',{name:/预览移开/})
    await fix.click();await btn('确认修改').waitFor();assert.ok(await btn('保存工程').isDisabled())
    await click('直走一次');await ended('arrived');await shot('07-repair')
    await click('对照原版');assert.ok(await btn('确认修改').isDisabled());await click('直走一次');await ended('blocked');await shot('08-compare')
    await click('放弃');await save('保存工程','discarded.zaojing');assert.deepEqual(await readWorld(join(dir,'discarded.zaojing')),original)
    await fix.click();await click('确认修改');await click('直走一次');await ended('arrived');await shot('09-confirmed')
    await save('保存工程','cleared.zaojing');const accepted=await report('cleared')
    await page.goto(host.url+'?sceneCache=on');await ready();await open('打开工程',join(dir,'cleared.zaojing'));await click('确认打开')
    await click('测量详情');await open('载入规则复测',join(dir,'cleared.json'));await click('收起详情')
    await click('聚焦两点');await click('直走一次');await ended('arrived');await shot('10-reopened');assert.deepEqual((await report('reopened')).report,accepted.report)
    const v=await stop();video={fps:v.fps,duration:v.durationSeconds,sourceHz:v.sourceHz,frames:v.encodedFrames}
  }
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[])
  await json('review.json',{mode,source:resolve(source),gpu,args,shots,video,comparisons,summary,errors,outside})
  assert.ok(comparisons.every(r=>r.maxError<.0001),'机位发生变化，请核对 camera-comparison.json')
  console.log('通过',dir)
}catch(e){await json('failure.json',{error:String(e),shots,errors,outside});await page.screenshot({path:join(dir,'failure.png')}).catch(()=>{});throw e}
finally{await browser.close();host.close()}
