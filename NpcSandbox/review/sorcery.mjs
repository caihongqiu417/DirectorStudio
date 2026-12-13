// Isolated software-rendered look development. No inference or shared server.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const out=process.env.NPC_OUT||join(tmpdir(),'NpcSorcery')
mkdirSync(out,{recursive:true})
const port=process.env.NPC_SORCERY_PORT||'47976',url='http://127.0.0.1:'+port
const server=spawn(process.execPath,['server.mjs'],{cwd:join(import.meta.dirname,'..'),
  env:{...process.env,NPC_PORT:port},windowsHide:true,stdio:['ignore','pipe','inherit']})
let browser
try{
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Cannot start '+url)})])
  browser=await chromium.launch({channel:process.env.NPC_BROWSER||'chrome',headless:true,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',c=>{if(c.type()==='error'){errors.push(c.text());console.log(c.text())}})
  await page.route(url+'/',route=>route.fulfill({contentType:'text/html',body:`<!doctype html>
    <link rel="icon" href="data:,">
    <script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
    <canvas width="672" height="378"></canvas>`}))
  await page.goto(url)
  const result=await page.evaluate(async spread=>{
    const [T,{sorcery},{ensemble},{atmosphere},{lens}]=await Promise.all([
      import('three'),import('/app/sorcery.mjs'),import('/app/ensemble.mjs'),import('/app/harbor.mjs'),import('/app/lens.mjs')])
    const canvas=document.querySelector('canvas')
    const r=new T.WebGLRenderer({canvas,preserveDrawingBuffer:true,antialias:true})
    r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.2
    const camera=new T.PerspectiveCamera(31,16/9,.04,110),scene=new T.Scene()
    const env=atmosphere(scene),update=sorcery(scene,env.glow),render=lens(r)
    const place=await ensemble(scene,env.glow)
    const take=await (await fetch('/examples/moonlight.take.json')).json()
    const c=take.cues[3]
    const pose=f=>place(take,c.frame+f,spread,c,f/30,c.frames/30)
    const palm=a=>a.person.bones['finger3-1R'].getWorldPosition(new T.Vector3())
    const actors=pose(17)
    const origin=palm(actors[0])
    const to=actors[1].at.clone().add(new T.Vector3(-.24,1.18,0))
    const midpoint=(actors[0].at.x+actors[1].at.x)*.5
    const distance=Math.max(4.2,1.38*actors[1].at.distanceTo(actors[0].at))
    window.draw=(f,kind='cast',hit=true,reverse=false,seed=2026,raw=false)=>{
      const elapsed=f/30,time=(c.frame+f)/30
      const hand=palm(pose(f)[0])
      env.update(time)
      update(kind?{time,elapsed,origin,hand,to,from:actors[0].at,stepping:true,
        release:17/30,arrival:23/30,duration:48/30,kind,hit,seed,color:0x41cfff}:null)
      camera.position.set(midpoint,1.32,reverse?-distance:distance)
      camera.lookAt(midpoint,.85,0)
      camera.updateProjectionMatrix()
      render(scene,camera,raw?'wide':'pair',distance)
      return canvas.toDataURL('image/jpeg',.95).split(',')[1]
    }
    return [origin.toArray(),to.toArray()]
  },Number(process.env.NPC_SPREAD||1.28))
  console.log('origin, target',result)
  const draw=async(...args)=>Buffer.from(await page.evaluate(args=>window.draw(...args),args),'base64')
  const shots=[[12],[17],[21],[23],[26],[31],[39],[25,'brace'],[25,'evade',false],[21,'drive',true,true],
    [20,'ready'],[24,'impact'],[11,'charge'],[29,'cast',false],[24,null]]
  const images=[]
  for(const args of shots){
    const bytes=await draw(...args)
    images.push(bytes)
    writeFileSync(join(out,(args[1]===undefined?'cast':args[1])+'-'+args[0]+'.jpg'),bytes)
  }
  assert.deepEqual(errors,[])
  assert.ok(images[3].equals(await draw(23)),'Non-deterministic after seeking')
  assert.ok(!images[4].equals(await draw(26,'cast',false)),'Missing impact difference')
  assert.ok(!images[4].equals(await draw(26,'cast',true,false,5)),'Missing seed difference')
  assert.ok(images[14].equals(await draw(24,null)),'Hidden effect still draws')
  assert.ok(!images[9].equals(await draw(21,null,true,true)),'Drive should disturb dust')
  assert.ok(images[9].equals(await draw(21,'drive',false,true)),'Drive should have no hit effect')
  for(const f of [12,21,26,31]){
    writeFileSync(join(out,'wide-'+f+'.jpg'),await draw(f,'cast',true,false,2026,true))
  }
  if(process.argv.includes('--movie')){
    const output=join(out,'sorcery.mp4')
    const ff=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-vcodec','mjpeg','-framerate','30','-i','pipe:0',
      '-c:v','libx264','-threads','2','-preset','fast','-crf','15','-pix_fmt','yuv420p',output],
      {windowsHide:true,stdio:['pipe','ignore','inherit']})
    const done=once(ff,'exit')
    for(let f=0;f<48;f++)if(!ff.stdin.write(await draw(f)))await once(ff.stdin,'drain')
    ff.stdin.end()
    assert.equal((await done)[0],0)
  }
  console.log('7 states, seek / hit / miss / seed / hide passed',out)
}finally{
  await browser?.close()
  server.kill()
}
