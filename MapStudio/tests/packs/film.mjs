import {chromium} from 'playwright-core'
import {join,resolve} from 'node:path'
import {existsSync,mkdirSync,writeFileSync} from 'node:fs'
import {performance} from 'node:perf_hooks'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {serve} from '../../tools/packs/serve.mjs'

const root=resolve(process.argv[2]),out=join(root,process.argv[3]||'run')
const {server,url}=await serve(root)
const executablePath=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
const browser=await chromium.launch({headless:true,executablePath,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-first-run']})
const timing=[]
try{
  const page=await browser.newPage({viewport:{width:1296,height:670}})
  await page.goto(url)
  const ready=async()=>page.waitForSelector('body[data-ready=yes]')
  await ready()
  assert.match(await page.evaluate(()=>window.review.view.info()),/SwiftShader/)
  for(const name of ['market','yard']){
    const dir=join(out,name+'-frames')
    mkdirSync(dir,{recursive:true})
    await page.setInputFiles('#file',join(out,name+'.zaojing'))
    await ready()
    assert.equal(await page.locator('#msg.error').count(),0)
    const frames=90,fps=18
    const trip=await page.evaluate(n=>window.review.view.travel([0,0,6],-1.5,n),frames)
    assert.ok(Math.abs(trip.at[2]+1.5)<.001)
    const at=performance.now()
    for(let i=0;i<frames;i++){
      const [x,,z]=trip.samples[i]
      // Ease camera height over the single physical step without altering collisions.
      const samples=trip.samples.slice(Math.max(0,i-3),i+4)
      const y=1.59+samples.reduce((v,p)=>v+p[1],0)/samples.length
      const frame=await page.evaluate(({x,y,z,t})=>{
        const view=window.review.view
        const turn=Math.max(0,(t-.55)/.45)
        const angle=(1-Math.cos(turn*Math.PI))*.63
        view.move({eye:[x,y,z],target:[x-2*Math.sin(angle),y-.14,z-2*Math.cos(angle)],fov:72,aspect:16/9})
        return view.canvas.toDataURL('image/jpeg',.95).split(',')[1]
      },{x,y,z,t:i/(frames-1)})
      writeFileSync(join(dir,i+'.jpg'),Buffer.from(frame,'base64'))
    }
    const elapsed=(performance.now()-at)/1000
    timing.push({name,elapsed,frames,fps,cachedFramesPerSecond:frames/elapsed,seconds:frames/fps})
    console.log(timing.at(-1))
    execFileSync('ffmpeg',['-loglevel','error','-y','-framerate',String(fps),'-i',join(dir,'%d.jpg'),
      '-c:v','libx264','-threads','3','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',join(out,name+'.mp4')])
  }
  writeFileSync(join(out,'timing.json'),JSON.stringify(timing,null,2))
}finally{
  await browser.close()
  server.close()
}
