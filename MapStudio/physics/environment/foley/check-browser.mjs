// node check-browser.mjs OUTPUT_DIRECTORY
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Session,blank,compile} from '../../../dist/sdk/index.js'
if(!process.argv[2])throw Error('Supply a directory for the listening take and measurements')
const out=resolve(process.argv[2])
mkdirSync(out,{recursive:true})
process.env.TEMP=process.env.TMP=out
const {chromium}=await import('playwright-core')
const here=fileURLToPath(new URL('.',import.meta.url))
const write=(path,value)=>writeFileSync(join(out,path),JSON.stringify(value,null,2))

// Disposable map edit, including a shallow depression below an absolute water level.
const session=new Session(blank())
const paint=['stone','wood','sand','soil','bark','meadow','mud']
const area=i=>[[-2,3*i],[2,3*i],[2,3*i+3],[-2,3*i+3]]
const proposal=session.propose([
  {op:'terrain',values:{water:-.08,ground:'stone'}},
  ...paint.map((surface,i)=>({op:'insert',node:{id:'p'+i,name:surface,
    body:{kind:'patch',mode:'paint',surface,area:area(i),fade:0}}})),
  {op:'insert',node:{id:'bed',name:'Shallows',body:{kind:'patch',mode:'level',amount:-.23,area:area(6),fade:.2}}}
])
assert.equal(session.world.nodes.length,0)
assert.equal(proposal.world.nodes.length,8)
session.approve(proposal.id)
write('walk.world.json',session.world)
const rules={materials:{soil:'snow',bark:'leaves'}}
write('rules.json',rules)
const ground=compile(session.world).ground
const samples=Array.from({length:2401},(_,i)=>{
  const p=[0,i/100],spot=ground.sample(p)
  const material=spot.paint??session.world.terrain.ground
  return {height:ground.height(p),material,water:ground.waterAt(p),vegetation:material==='meadow'?.9:0}
})
assert.ok(samples[1950].water>samples[1950].height)
const files={
  '/model.mjs':join(here,'index.mjs'),'/view.js':resolve(here,'../../../../StudioKit/foley-view.js'),
  '/three.module.js':resolve(here,'../../node_modules/three/build/three.module.js'),
  '/three.core.js':resolve(here,'../../node_modules/three/build/three.core.js')
}
const browser=await chromium.launch({headless:true,channel:process.env.STUDIO_BROWSER?undefined:'chrome',
  executablePath:process.env.STUDIO_BROWSER,args:['--autoplay-policy=user-gesture-required']})
const errors=[]
try{
  const page=await browser.newPage()
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname
    if(files[path])return route.fulfill({body:readFileSync(files[path]),contentType:'text/javascript'})
    return route.fulfill({body:path==='/'?'<iframe src="/stage"></iframe>':'<canvas></canvas><button>Listen</button>',contentType:'text/html'})
  })
  await page.goto('https://foley.test/')
  const frame=page.frames()[1]
  await frame.evaluate(async()=>{
    const [{createFoley},{createFoleyView},THREE]=await Promise.all([import('/model.mjs'),import('/view.js'),import('/three.module.js')])
    const camera=new THREE.PerspectiveCamera()
    camera.lookAt(0,0,1)
    const stage={camera,THREE,canvas:document.querySelector('canvas')}
    window.view=opts=>createFoleyView(stage,{createFoley,...opts})
    document.querySelector('button').onclick=()=>{
      const owned=view({})
      const ctx=new AudioContext(),meter=ctx.createAnalyser()
      meter.connect(ctx.destination)
      const live=view({context:ctx,destination:meter})
      window.test={owned,live,ctx,meter,ready:Promise.all([owned.unlock(),live.unlock()])}
    }
  })
  await frame.locator('button').click()
  const live=await frame.evaluate(async()=>{
    const {live,owned,ctx,meter,ready}=window.test
    const ok=await ready
    const buffer=new Float32Array(meter.fftSize)
    function peak(){
      meter.getFloatTimeDomainData(buffer)
      return Math.max(...buffer.map(Math.abs))
    }
    const wait=ms=>new Promise(done=>setTimeout(done,ms))
    const input={actors:[{x:0,y:0,z:0}],wind:{x:9},weather:{rain:.86}}
    const costs=[]
    for(let i=0;i<45;i++){
      const start=performance.now()
      live.step(1/60,{...input,events:i%12===0?[{type:'step'}]:[]})
      costs.push(performance.now()-start)
      await wait(15)
    }
    const playing=peak()
    live.setVolume(0)
    await wait(190);const mute=peak()
    live.setVolume(.8);live.step(1/60,input)
    await wait(165);const audible=peak()
    live.setPaused(true)
    await wait(205);const pause=peak()
    live.setPaused(false);live.step(1/60,input)
    await wait(750);const noTicks=peak()
    live.reset()
    const voices=live.activeVoices
    live.dispose();owned.dispose()
    const shared=ctx.state
    await ctx.close()
    return {ok,playing,mute,audible,pause,noTicks,voices,shared,sampleRate:ctx.sampleRate,
      coldMs:costs[0],warmP95Ms:costs.slice(1).sort((a,b)=>a-b)[41]}
  })
  console.log('Live audio',live)
  assert.deepEqual(live.ok,[true,true])
  assert.ok(live.playing>.001&&live.audible>.001)
  assert.ok(Math.max(live.mute,live.pause,live.noTicks)<.00002)
  assert.equal(live.voices,0);assert.equal(live.shared,'running')
  const stress=await frame.evaluate(async()=>{
    async function bounce(count,blocked=false){
      const ctx=new OfflineAudioContext(2,48000,48000)
      const fx=view({context:ctx,volume:1,occluded:()=>blocked})
      await fx.unlock()
      const hits=Array.from({length:count},(_,id)=>({id,x:count===1?4:0,y:1,z:.4,radius:3,strength:3}))
      fx.step(1/60,{actors:[{id:1,x:0,y:0,z:0}],hits})
      const active=fx.activeVoices
      const wave=await ctx.startRendering()
      let peak=0,sum=0,hi=0
      const data=wave.getChannelData(0)
      for(let i=1;i<data.length;i++){
        peak=Math.max(peak,Math.abs(data[i]))
        sum+=data[i]**2;hi+=(data[i]-data[i-1])**2
      }
      fx.dispose()
      return {active,peak,rms:Math.sqrt(sum/data.length),brightness:hi/sum}
    }
    return {burst:await bounce(128),clear:await bounce(1),blocked:await bounce(1,true)}
  })
  console.log('Stress',stress)
  assert.ok(stress.burst.active===24&&stress.burst.peak<1)
  assert.ok(stress.clear.rms>stress.blocked.rms&&stress.clear.brightness>stress.blocked.brightness)
  const {pcm,events,levels,peak,peakVoices}=await frame.evaluate(async({samples,rules})=>{
    const sr=48000,seconds=24,fps=60
    const ctx=new OfflineAudioContext(2,seconds*sr,sr)
    const surface=(_,z)=>samples[Math.max(0,Math.min(2400,Math.round(100*z)))]
    const controller=view({context:ctx,surface,rules})
    await controller.unlock()
    let peakVoices=0
    const events=[]
    function tick(k){
      const t=k/fps,z=Math.min(t*1.5,22.5)
      const u=Math.min(.8,Math.max(0,t-14.25))
      const hero={id:'p',x:0,y:surface(0,z).height+4.9*u*(.8-u),z,grounded:!(u>0&&u<.8),vy:3.92-9.8*u}
      const hits=k===966||k===1035||k===1230?[{x:k===966?3.2:k===1035?-3.2:0,y:.8,z,id:k,radius:1.5,strength:1.12}]:[]
      const storm=Math.min(1,Math.max(0,Math.min(t-18,23-t)))
      const q=controller.step(1/fps,{actors:[hero],hits,wind:{x:8*storm,z:3*storm},weather:{rain:storm*.85}})
      peakVoices=Math.max(peakVoices,controller.activeVoices)
      for(const c of q.cues)events.push({frame:k,seconds:t,...c})
    }
    tick(0)
    // Chromium quantizes suspended offline time to a render quantum (128 frames).
    const tasks=[]
    for(let k=1;k<fps*seconds;k++)tasks.push(ctx.suspend(k/fps).then(()=>{tick(k);return ctx.resume()}))
    const rendered=await ctx.startRendering()
    await Promise.all(tasks)
    controller.dispose()
    const channels=[rendered.getChannelData(0),rendered.getChannelData(1)]
    const raw=new Int16Array(rendered.length*2)
    let peak=0
    const levels=[]
    for(let s=0;s<seconds;s++){
      const power=[0,0]
      for(let i=sr*s;i<sr*(s+1);i++)for(let j=0;j<2;j++){
        const a=channels[j][i]
        if(!Number.isFinite(a))throw Error('Non-finite sample')
        peak=Math.max(peak,Math.abs(a))
        power[j]+=a*a
        raw[2*i+j]=Math.round(Math.max(-1,Math.min(1,a))*32767)
      }
      levels.push(power.map(v=>Math.sqrt(v/sr)))
    }
    let str=''
    const bytes=new Uint8Array(raw.buffer)
    for(let i=0;i<bytes.length;i+=32768)str+=String.fromCharCode(...bytes.subarray(i,i+32768))
    return {pcm:btoa(str),events,levels,peak,peakVoices}
  },{samples,rules})
  const audio=Buffer.from(pcm,'base64'),header=Buffer.alloc(44)
  header.write('RIFF');header.writeUInt32LE(audio.length+36,4);header.write('WAVEfmt ',8)
  header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(2,22)
  header.writeUInt32LE(48000,24);header.writeUInt32LE(48000*4,28);header.writeUInt16LE(4,32)
  header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(audio.length,40)
  writeFileSync(join(out,'walk.wav'),Buffer.concat([header,audio]))
  write('report.json',{browser:browser.version(),live,stress,offline:{peak,peakVoices,levels,events}})
  console.log('Offline audio',peak,peakVoices,levels,events.length)
  assert.ok(peak>.06&&peak<.96&&peakVoices<=24)
  assert.ok(levels[16][0]>2*levels[16][1]&&levels[17][1]>2*levels[17][0])
  for(const type of ['step','jump','land','brush','splash','hit'])assert.ok(events.some(e=>e.type===type),type)
  for(const material of ['stone','wood','sand','snow','leaves','grass','mud'])assert.ok(events.some(e=>e.material===material),material)
  for(let i=0;i<15;i++)assert.ok(levels[i][0]>.001)
  assert.deepEqual(errors,[])
}finally{await browser.close()}
