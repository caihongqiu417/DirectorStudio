/** A film follows existing navigation links, preserving feet from the public
 * walker. The itinerary and gaze cues are test data, never generation rules.
 * Angles are in degrees, positions in metres, times in seconds. */
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {unzipSync,strFromU8} from 'fflate'
import assert from 'node:assert/strict'
import {compile,readWorld,buildNavigation,replayWalk,walk,ease} from '../dist/sdk/index.js'
import {start,reports,base} from './driver.mjs'

const src=await readFile(process.argv[2])
const {legs,angles,seconds}=JSON.parse(await readFile(process.argv[3],'utf8'))
const zip=unzipSync(src),read=key=>JSON.parse(strFromU8(zip[key]))
assert.ok(!zip['assemblies.json'],'带装配的导航请使用装配专用编译入口。')
const site=compile(readWorld(read('world.json'))),rules={mode:'links',resolution:.05}
const graph=buildNavigation(site,read('navigation.json'),rules)
const fps=30,width=1920,height=1080,eyeAboveFeet=1.67
let feet,eyeY,previous,peak=0
const track=[],poses=[],legsMeasured=[]
const mix=(a,b,k)=>a+(b-a)*k
const angle=t=>{
  let r=angles.findIndex(q=>q[0]>=t)
  if(r<0)return angles.at(-1).slice(1)
  if(!r)return angles[0].slice(1)
  const a=angles[r-1],b=angles[r],u=ease(a[0],b[0],t)
  return [mix(a[1],b[1],u),mix(a[2],b[2],u)]
}
const path=[]
for(const [a,b,t0,t1] of legs){
  const trip=graph.route(a,b)
  assert.ok(trip&&t0<t1&&t0>=(path.at(-1)?.t1??0),a+' → '+b)
  assert.ok(replayWalk(site,trip,rules).maxError<1e-6)
  if(path.length)assert.deepEqual(trip.points[0],path.at(-1).points.at(-1))
  const cumulative=[0]
  for(const [i,p] of trip.points.entries())if(i){
    const q=trip.points[i-1]
    cumulative.push(cumulative.at(-1)+Math.hypot(p[0]-q[0],p[2]-q[2]))
  }
  legsMeasured.push({a,b,t0,t1,lengthM:trip.length})
  path.push({points:trip.points,cumulative,t0,t1})
}
assert.ok(seconds>=path.at(-1).t1)
function station(time){
  const {points,cumulative,t0,t1}=path.find(p=>time<=p.t1)??path.at(-1)
  const u=Math.min(1,Math.max(0,(time-t0)/(t1-t0))),ramp=.14
  const k=u<ramp?u*u/(2*ramp):u>1-ramp?1-ramp-(1-u)**2/(2*ramp):u-ramp/2
  const d=k/(1-ramp)*cumulative.at(-1)
  const j=cumulative.findIndex(x=>x>=d)
  if(j<0)return points.at(-1)
  if(!j)return points[0]
  const f=(d-cumulative[j-1])/(cumulative[j]-cumulative[j-1])
  return points[j].map((v,k)=>mix(points[j-1][k],v,f))
}
for(let i=0;i<fps*seconds;i++){
  const time=i/fps,p=station(time)
  feet=previous?walk(site,feet,p[0]-previous[0],p[2]-previous[2]):p
  previous=p
  peak=Math.max(peak,Math.hypot(feet[0]-p[0],feet[2]-p[2]))
  eyeY=eyeY===undefined?feet[1]+eyeAboveFeet:mix(eyeY,feet[1]+eyeAboveFeet,1-Math.exp(-1/(fps*.085)))
  const [yaw,pitch]=angle(time).map(a=>a*Math.PI/180)
  const eye=[feet[0],eyeY,feet[2]],target=[feet[0]+Math.sin(yaw),eyeY+Math.tan(pitch),feet[2]-Math.cos(yaw)]
  track.push({time,view:{eye,target,fov:64,aspect:width/height}})
  poses.push(feet)
}
assert.ok(peak<.001,'路线偏离 '+peak+' 米')
const sha256=createHash('sha256').update(src).digest('hex')
await writeFile(join(reports,'path.json'),JSON.stringify({sha256,world:site.world.id,fps,width,height,peak,legsMeasured,track,poses}),{flag:'wx'})
const folder=join(reports,'frames')
await mkdir(folder)
const {page,browser,errors}=await start(width,height)
try{
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  const scene=await page.evaluate(b=>window.sequence.load(b),src.toString('base64'))
  assert.equal(scene.id,site.world.id)
  for(const [i,f] of track.entries()){
    const bytes=await page.evaluate(({view,time})=>{
      const v=window.sequence.viewport
      v.renderAt(view,time,'beauty')
      return v.canvas.toDataURL('image/jpeg',.97).split(',')[1]
    },f)
    await writeFile(join(folder,String(i).padStart(4,'0')+'.jpg'),Buffer.from(bytes,'base64'))
    if(!(i%90))console.log(i,poses[i])
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
execFileSync('ffmpeg',['-v','error','-framerate',String(fps),'-i','frames/%04d.jpg','-vf','format=yuv420p','-threads','4','-c:v','libx264','-preset','veryfast','-crf','16','-movflags','+faststart','walk.mp4'],{cwd:reports,windowsHide:true})
console.log({frames:track.length,seconds,peak,legsMeasured})
