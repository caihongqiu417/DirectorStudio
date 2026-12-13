import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {unzipSync,strFromU8} from 'fflate'
import {start,base,reports} from './driver.mjs'
import {compile,readWorld,walk,ease} from '../dist/sdk/index.js'
import assert from 'node:assert/strict'

/** A deterministic replay, separate from the actual screen recording.
 * Keep the walker's physical feet, independent camera keyframes and the
 * simulation time so a dropped preview frame never speeds up the route. */
const source=await readFile(join(reports,'mountain.zaojing'))
const site=compile(readWorld(JSON.parse(strFromU8(unzipSync(source)['world.json']))))
const report=JSON.parse(await readFile(join(reports,'passage.json'),'utf8'))
assert.equal(site.world.id,report.data.worldId)
const fps=30,width=1920,height=1080
const trajectory=[],points=report.forward.points
const [x,y,z]=points[0],[endX,,endZ]=points.at(-1)
const dx=endX-x,dz=endZ-z
const length=Math.hypot(dx,dz)
const yaw=Math.atan2(dx,-dz)
const seat=site.objects.find(n=>n.body.kind==='prop'&&n.body.asset==='teatable')
const cameraHeight=1.67
let feet=[x,y,z],eyeY=y+cameraHeight
const travel=(t,a,b,ramp=.14)=>{
  const f=Math.max(0,Math.min(1,(t-a)/(b-a)))
  const k=f<ramp?f*f/(2*ramp):f>1-ramp?1-ramp-(1-f)**2/(2*ramp):f-.5*ramp
  return k/(1-ramp)
}
const target=seat?Math.max(.1,Math.min(.9,((seat.position[0]-x)*dx+(seat.position[2]-z)*dz)/length**2)):.65
let deviation=0
for(let i=0;i<fps*31;i++){
  const t=i/fps
  const u=target*travel(t,.4,8.7)+(1-target)*travel(t,12.8,17.2)-travel(t,20,30)
  const px=x+dx*u,pz=z+dz*u
  feet=walk(site,feet,px-feet[0],pz-feet[2])
  deviation=Math.max(deviation,Math.hypot(feet[0]-px,feet[2]-pz))
  eyeY+=(feet[1]+cameraHeight-eyeY)*(1-Math.exp(-1/(fps*.105)))
  const glance=ease(7.45,9.6,t)-ease(11.05,13.3,t)
  const step=ease(0,.25,u)-ease(.34,.64,u)
  const turn=ease(17.4,20.55,t)
  const dir=yaw+glance*1.53+turn*Math.PI
  const pitch=.06-.125*step-.26*glance+.13*turn-.26*ease(22.2,24.25,t)+.14*ease(27,29,t)
  const eye=[feet[0],eyeY,feet[2]]
  trajectory.push({time:t,feet,view:{eye,target:[eye[0]+Math.sin(dir),eyeY+Math.tan(pitch),eye[2]-Math.cos(dir)],aspect:width/height,fov:61}})
}
assert.ok(deviation<.001)
await writeFile(join(reports,'tour.json'),JSON.stringify({fps,width,height,deviation,trajectory}))
await mkdir(join(reports,'tour-frames'),{recursive:true})
const {page,browser,errors}=await start(width,height)
try{
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  await page.evaluate(data=>window.sequence.load(data),source.toString('base64'))
  for(const [i,frame] of trajectory.entries()){
    const jpeg=await page.evaluate(({time,view})=>{
      const v=window.sequence.viewport
      v.renderAt(view,time,'beauty')
      return v.canvas.toDataURL('image/jpeg',.965).split(',')[1]
    },frame)
    await writeFile(join(reports,'tour-frames',String(i).padStart(5,'0')+'.jpg'),Buffer.from(jpeg,'base64'))
    if(i%150===0)console.log(i,frame.feet)
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
execFileSync('ffmpeg',['-v','error','-y','-framerate',String(fps),'-i','tour-frames/%05d.jpg','-frames:v',String(trajectory.length),'-vf','format=yuv420p','-threads','4','-c:v','libx264','-preset','veryfast','-crf','16','-movflags','+faststart','tour.mp4'],{cwd:reports,windowsHide:true})
