// node tests/motion-review.mjs <输出目录> [--movie]
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const output = process.argv[2] || join(tmpdir(),'skillstudio-motion')
const studio = fileURLToPath(new URL('../',import.meta.url))
const fps = 30
const generated=process.argv.includes('--generated')
const owl=process.argv.includes('--owl')
const seconds=generated?3.2:1.4
const shots = generated?['wave','push']:process.argv.includes('--transfer')
  ? ['channel','importMage','importRanger','move']
  : ['idle','cast','gather','sweep','leap','hit','frozen']
await mkdir(output,{recursive:true})
const js = (await build({
  bundle:true, write:false, format:'esm',
  stdin:{resolveDir:studio,contents:`
import * as T from 'three'
import {loadActor, humanoidChoices, loadMotion} from './motion/index'
import {generateMotion} from './motion/service/index'
const canvas = document.querySelector('canvas')
const renderer = new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true})
renderer.setSize(1120,570)
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFShadowMap
const scene=new T.Scene(), camera=new T.PerspectiveCamera(26,1120/570,.01,80)
scene.background=new T.Color(0x283143)
const sun=new T.DirectionalLight(0xffecd9,2)
sun.position.set(4,7,4)
sun.castShadow=true
sun.shadow.mapSize.set(2048,2048)
sun.shadow.normalBias=.012
scene.add(sun,new T.HemisphereLight(0xffffff,0x8c8194,1.8))
const rim=new T.DirectionalLight(0x94d4ff,3)
rim.position.set(-3,2,-3)
scene.add(rim)
const floor=new T.Mesh(new T.PlaneGeometry(60,60),new T.MeshStandardMaterial({color:0x3d465b}))
floor.receiveShadow=true
floor.rotation.x=-Math.PI/2
scene.add(floor)
const cast=await Promise.all(${owl}?['owl','owl','owl'].map(loadActor):humanoidChoices.map(c=>loadActor(c.id)))
async function take(id,name) {
  const buffer=await (await fetch('/actors/'+id+'.glb')).arrayBuffer()
  const {clips}=await loadMotion(id+'.glb',buffer)
  const clip=clips.find(c=>c.name===name)
  return {clip,start:0,end:clip.duration,speed:clip.duration/1.3}
}
const imports=${process.argv.includes('--transfer')} ? {
  importMage:await take('mage','Spellcast_Shoot'),
  importRanger:await take('ranger','Throw')
} : {}
if(${generated})for(const [name,text,seed,duration] of [['wave','右手挥手',1,3],['push','双手向前推',7,2]]){
  const {filename,data}=await generateMotion({text,seed,duration})
  const {clips:[clip]}=await loadMotion(filename,data)
  imports[name]={clip,start:0,end:clip.duration,speed:1}
}
const markers=cast.map((actor,i) => {
  actor.root.position.x=(i-(cast.length-1)/2)*1.83
  scene.add(actor.root)
  const marker=new T.Mesh(new T.SphereGeometry(.05),new T.MeshBasicMaterial({color:0x40fce0}))
  scene.add(marker)
  return marker
})
window.draw=({action,time,view})=>{
  camera.position.set(0,2.1,8.7)
  camera.lookAt(0,1.23,0)
  cast.forEach((a,i)=>{
    const hand=${generated}?(action==='wave'?'right':'center'):${process.argv.includes('--transfer')}?'right':['right','center','left','right'][i]
    a.root.rotation.y=(view==='back'?Math.PI:view==='side'?1.42:0)+(${owl}?[.8,0,-1.36][i]:0)
    const walk=action==='move'?(time-.7)*.8:0
    a.root.position.x=(i-(cast.length-1)/2)*1.83+walk*Math.sin(a.root.rotation.y)
    a.root.position.z=walk*Math.cos(a.root.rotation.y)
    const options=action==='channel'?{action:'cast',release:.8,channel:{count:3,interval:.175}}:
        imports[action]?{action:'cast',motion:imports[action]}:{action}
    a.sample({time,hand,release:.65,duration:1.4,power:1,speed:.8,...options})
    markers[i].position.copy(a.point(hand))
    markers[i].visible=action!=='idle'
  })
  renderer.render(scene,camera)
  return canvas.toDataURL('image/jpeg',.94).split(',')[1]
}
  `}
})).outputFiles[0].contents
const server = createServer(async (req,res) => {
  if(req.url==='/') res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<!doctype html><canvas></canvas><script type="module" src="/main.js"></script>')
  else if(req.url==='/main.js') res.writeHead(200,{'Content-Type':'text/javascript'}).end(js)
  else if(/^\/actors\/[a-z]+\.glb$/.test(req.url)) res.writeHead(200,{'Content-Type':'model/gltf-binary'}).end(await readFile(join(studio,'public',req.url)))
  else if(/^\/models\/sprongmotion\.(js|bin|wasm)$/.test(req.url)) res.writeHead(200,{'Content-Type':req.url.endsWith('.js')?'text/javascript':'application/octet-stream'}).end(await readFile(join(studio,'public',req.url)))
  else if(req.url==='/favicon.ico') res.writeHead(204).end()
  else res.writeHead(404).end()
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome',headless:true,args:['--enable-unsafe-swiftshader',...(generated?['--disable-gpu','--use-angle=swiftshader']:[])]})
try {
  const page=await browser.newPage()
  page.on('pageerror',e=>console.error(e))
  page.on('console',msg=>{if(msg.type()==='error') console.error(msg.text())})
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.waitForFunction(()=>window.draw!=null,null,{timeout:90000})
  const draw=async (action,time,view)=>Buffer.from(await page.evaluate(args=>window.draw(args),{action,time,view}),'base64')
  for (const action of shots) for(const view of ['front','side','back']) {
    await writeFile(join(output,action+'-'+view+'.jpg'),await draw(action,generated?1.3:.65,view))
  }
  if(process.argv.includes('--transfer')) {
    for(const i of [24,29,35]) for(const view of ['front','side']) {
      await writeFile(join(output,'hand-'+i+'-'+view+'.jpg'),await draw('channel',i/fps,view))
    }
  }
  if(process.argv.includes('--movie')) {
    for(const view of ['front','back']) {
      const movie=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0','-c:v','libx264','-crf','17','-pix_fmt','yuv420p',join(output,view+'.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true})
      for(const action of shots) for(let i=0;i<seconds*fps;i++) {
        if(!movie.stdin.write(await draw(action,i/fps,view))) await once(movie.stdin,'drain')
      }
      movie.stdin.end()
      if((await once(movie,'exit'))[0]) throw Error('视频编码失败')
    }
  }
  console.log(output)
} finally {
  await browser.close()
  server.close()
}
