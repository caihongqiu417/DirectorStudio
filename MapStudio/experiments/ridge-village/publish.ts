import {readFile,writeFile,copyFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {strFromU8,unzipSync} from 'fflate'
import {PerspectiveCamera,Vector3} from 'three'
import {compile} from '../../sdk/compiler.js'
import {readWorld} from '../../sdk/session.js'
import type {XYZ} from '../../sdk/model.js'

const here=fileURLToPath(new URL('.',import.meta.url)),out=process.env.RIDGE_OUT!
assert.match(out,/^C:[\\/]/i)
assert.equal(resolve(out,'temp'),process.env.TEMP)
const get=(s:string)=>readFile(join(out,s),'utf8')
const json=async(s:string)=>JSON.parse(await get(s))
const raw=async(s:string)=>readWorld(JSON.parse(strFromU8(unzipSync(new Uint8Array(await readFile(join(out,s))))['world.json'])))
const put=(s:string,text:string)=>writeFile(join(out,s),text,'utf8')
const world=await raw('views/scene.zaojing'),site=compile(world)
assert.deepEqual(world,await raw('movie/scene.zaojing'))
const shot=world.cameras[3].view,cam=new PerspectiveCamera(shot.fov,shot.aspect,.07,3000)
cam.position.fromArray(shot.eye)
cam.lookAt(...shot.target)
cam.updateMatrixWorld()
const project=([x,y,z]:XYZ)=>{
  const p=new Vector3(x,y,z).project(cam)
  return (800*(1+p.x)).toFixed(1)+','+(450*(1-p.y)).toFixed(1)
}
const colors=['#fac866','#8befe8','#ef8d9d','#d9fe84','#c1a7ff']
const routes=site.ground.decks.map((r,i)=>{
  const points=r.curve.points.map(([x,z])=>project([x,site.ground.streetHeight(r,[x,z]),z])).join(' ')
  return {name:r.node.name,length:r.curve.length,color:colors[i],points}
})
const trail=await json('movie/track.json')
routes.push({name:'',length:0,color:'white',points:trail.track.map((q:{feet:XYZ})=>project(q.feet)).join(' ')})
const stages=[['step0','空白工程'],['step1','地形与山脊'],['clay','路网与建筑白模'],['step3','门楼、灯火和陈设'],['step4','树木、芒草与野花'],['step5','斜阳与薄雾']]
const file=(await readFile(join(here,'review.html'),'utf8')).replace('/*DATA*/null',JSON.stringify({routes,stages}))
await put('index.html',file)
const refs=JSON.parse(await readFile(resolve(here,'../../data/credits.json'),'utf8'))
const ids=new Set(['stone','board','wood','ashlar','paving','clear','sunset',world.terrain.ground,world.terrain.high,world.terrain.steep])
for(const n of site.objects){
  const b=n.body
  if('surface' in b)ids.add(b.surface)
  if(b.kind==='prop')ids.add(b.asset)
  if(b.kind==='building'){ids.add(b.trim);ids.add(b.tiles);ids.add(b.wall)}
}
const used=refs.filter((ref:{id:string})=>ids.has(ref.id))
for(const ref of used)for(const [name,digest] of Object.entries(ref.sha256)){
  const actual=await readFile(resolve(here,'../../data',name))
  assert.equal(createHash('sha256').update(actual).digest('hex'),digest,name)
}
await put('sources.json',JSON.stringify({project:world.assets,library:used,procedural:[
  {name:'@dgreenheck/ez-tree',version:'1.1.0',license:'MIT',source:'https://github.com/dgreenheck/ez-tree'},
  {source:'MapStudio/renderer',name:'architecture, routes, meadow, wildflowers, landscape, light'}
]},null,2))
const panels=stages.map(([key,label],i)=>'<div><img src="views/'+key+'.jpg"><p><b>0'+(i+1)+'</b>'+label+'</p></div>').join('')
await put('process.html',`<!doctype html><meta charset="utf-8">
<style>
*{box-sizing:border-box}body{margin:0;width:3000px;padding:80px;background:#101914;color:#f7f1e4;font-family:"Microsoft YaHei",sans-serif}
header,footer{display:flex;align-items:center;justify-content:space-between}header{margin:0 0 52px;font-size:34px;letter-spacing:.09em}
h1{font:700 76px "SimSun",serif;letter-spacing:.14em;margin:0}main{display:grid;grid-template-columns:repeat(2,1fr);gap:28px 40px}
img{width:1400px;display:block}p{font-size:37px;margin:20px 0 22px}b{color:#e6b477;margin-right:32px}
footer{font-size:31px;color:#b0bdae;border-top:2px solid #516351;padding-top:37px}
</style>
<header><h1>雁回岭 · 秋驿</h1><span>造境　/　从空白到山村</span></header>
<main>${panels}</main>
<footer><span>SDK 脚本搭建　·　同一机位实拍　·　全程可编辑</span><span>320 × 320 米　/　15 栋建筑　/　5 条道路</span></footer>`)
if(!process.argv.includes('--prepare')){
  const checks=await json('checks.json')
  assert.deepEqual(world,await raw('ui/restored.zaojing'))
  assert.deepEqual({...world,sky:{...world.sky,haze:.71}},await raw('ui/fog.zaojing'))
  for(const folder of ['ui','movie','views'])assert.deepEqual(await json(folder+'/errors.json'),[])
  assert.equal(trail.ms.length,trail.spec.count)
  await copyFile(join(out,'movie/play.mp4'),join(out,'play.mp4'))
  const video=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height,duration,nb_frames,avg_frame_rate,codec_name','-of','json',join(out,'play.mp4')],{encoding:'utf8'})).streams[0]
  assert.equal(Number(video.nb_frames),checks.movie.count)
  assert.equal(video.avg_frame_rate,'24/1')
  const browser=await chromium.launch({executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,
    args:['--disable-gpu','--disable-accelerated-video-decode','--disable-background-networking','--disk-cache-dir='+join(out,'temp','proof')]})
  try{
    const page=await browser.newPage({viewport:{width:3000,height:1800}})
    const errors:string[]=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('requestfailed',r=>errors.push(r.url()+' '+r.failure()?.errorText))
    await page.goto(pathToFileURL(join(out,'process.html')).href)
    await page.screenshot({path:join(out,'process.jpg'),fullPage:true,quality:95})
    await page.setViewportSize({width:1400,height:880})
    await page.goto(pathToFileURL(join(out,'index.html')).href)
    await page.screenshot({path:join(out,'temp/index.jpg'),quality:85})
    for(const btn of await page.locator('#tabs button').all()){
      await btn.click()
      await page.locator('#view').evaluate((img:HTMLImageElement)=>img.decode())
    }
    assert.equal(await page.locator('#roads tr').count(),5)
    await page.locator('#map').screenshot({path:join(out,'temp/map.jpg'),quality:90})
    await page.locator('#layers').click()
    assert.equal(await page.locator('#map svg').isVisible(),false)
    await page.evaluate(async()=>{
      const imgs=Array.from(document.images)
      for(const i of imgs)i.loading='eager'
      await Promise.all(imgs.map(i=>i.decode()))
    })
    const playback=await page.evaluate(async()=>{
      const clip=document.querySelector('video')!
      clip.muted=true
      const t=performance.now()
      await clip.play()
      await new Promise<void>((ok,no)=>{clip.onended=()=>ok();clip.onerror=()=>no(Error('无法播放'));setTimeout(()=>no(Error('未播完')),45000)})
      return {duration:clip.duration,rate:clip.playbackRate,elapsed:(performance.now()-t)/1000,frames:clip.getVideoPlaybackQuality().totalVideoFrames,dropped:clip.getVideoPlaybackQuality().droppedVideoFrames}
    })
    await page.setViewportSize({width:390,height:820})
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
    assert.equal(playback.frames,checks.movie.count)
    assert.equal(playback.rate,1)
    assert.deepEqual(errors,[])
    await put('release.json',JSON.stringify({video,playback,uiRestored:true,errors,assetCreditEntries:used.length},null,2))
    console.log(video,playback)
  }finally{await browser.close()}
}
