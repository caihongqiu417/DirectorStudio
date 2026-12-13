import {run,output,save} from './browser.mjs'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
const bytes=(name,data)=>writeFile(join(output,name),Buffer.from(data,'base64'))
const sha=data=>createHash('sha256').update(data).digest('hex')
const seconds=1.25
async function confirm(page,id,weather){
  const p=await page.evaluate(({id,weather})=>window.lab.preview(id,weather),{id,weather})
  assert(p.id&&p.diff.added.length)
  // Test harness is the explicit reviewer for these fixtures only. The
  // interactive entry never accepts a preview on behalf of a player.
  const world=await page.evaluate(token=>window.lab.confirm(token),p.id)
  return {world,sky:p.sky}
}
async function stills(page){
  const records=[]
  const data=await page.evaluate(()=>({scenes:window.lab.scenes,weather:window.lab.weather,layers:window.lab.layers}))
  async function shot(key,view,study,ablate=false){
    const file=key.split('-').slice(0,2).join('-')+'.zaojing'
    const result={key,file,view,worldId:study.world.id,sky:study.world.sky,source:study.sky,
      seconds,frames:{}}
    for(const mode of ['old',...(ablate?data.layers:[]),'all','reset']){
      const sample=await page.evaluate(async({view,mode,seconds})=>{
        const lab=window.lab,preset=mode==='reset'?'old':mode
        const ms=lab.pose(view,seconds,preset)
        const planes=mode==='old'||mode==='all'?await lab.meter.planes(view):undefined
        const measured=lab.meter.read(mode==='old')
        return {ms,planes,measured,png:lab.png()}
      },{view,mode,seconds})
      const {png,...fields}=sample
      result.frames[mode]={...fields,sha:sha(png)}
      if(mode!=='reset')await bytes(key+'-'+mode+'.png',png)
    }
    const f=result.frames
    result.stable=JSON.stringify(f.old.planes)===JSON.stringify(f.all.planes)
    result.reversible=f.old.sha===f.reset.sha
    records.push(result)
    await save('metrics.json',records)
    console.log(key,'stable',result.stable,'reset',result.reversible,'ms',Math.round(f.all.ms),
      'shade',f.old.measured.shadeMean?.toFixed(1),f.all.measured.shadeMean?.toFixed(1),'clip',f.all.measured.channelClip.toFixed(4))
  }
  for(const scene of data.scenes)for(const w of Object.keys(data.weather)){
    const study=await confirm(page,scene.id,w)
    const key=scene.id+'-'+w
    await bytes(key+'.zaojing',await page.evaluate(()=>window.lab.save()))
    await shot(key,scene.view,study,key==='grove-clear'||key==='hall-mist'||key==='field-sunset')
    if(w===(scene.id==='yard'?'sunset':'clear'))for(const [name,view] of Object.entries(scene.extra)){
      await shot(key+'-'+name,view,study,name==='backlit')
      if(name==='backlit'){
        const imgs=await page.evaluate(({view,seconds})=>window.lab.isolate(window.lab.v,view,seconds),{view,seconds})
        for(const [k,img] of Object.entries(imgs))await bytes('glow-'+k+'.png',img)
      }
    }
  }
  const src=await readFile(process.argv[2])
  const world=await page.evaluate(data=>window.lab.load(data),src.toString('base64'))
  const archived=await page.evaluate(()=>window.lab.save())
  await bytes('existing-opened.zaojing',archived)
  const reopened=await page.evaluate(data=>window.lab.load(data),archived)
  assert.deepEqual(reopened,world)
  await save('existing.json',{source:process.argv[2],sha:sha(src),worldId:world.id,nodes:world.nodes.length,roundTrip:true})
  for(const [i,cam] of world.cameras.slice(0,2).entries())await shot('existing-opened-'+i,{...cam.view,aspect:16/9},{world})
  assert(records.every(r=>r.stable&&r.reversible))
}

function camera(a,b,u){
  const ease=x=>x*x*(3-2*x)
  const t=ease(u),s=ease(Math.max(0,(u-.25)/.75))
  const eye=a.eye.map((x,i)=>x+(b.eye[i]-x)*t)
  const angles=v=>{
    const [x,y,z]=v.target.map((q,i)=>q-v.eye[i])
    return [Math.atan2(x,z),Math.atan2(y,Math.hypot(x,z))]
  }
  const [az,el]=angles(a),[az1,el1]=angles(b)
  const yaw=az+Math.atan2(Math.sin(az1-az),Math.cos(az1-az))*s
  const pitch=el+(el1-el)*s
  const dir=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)]
  return {eye,target:dir.map((d,i)=>eye[i]+6*d),fov:a.fov+(b.fov-a.fov)*s,aspect:16/9}
}
async function walk(page){
  const scene=await page.evaluate(()=>window.lab.scenes.find(s=>s.id==='grove'))
  const {world}=await confirm(page,scene.id,'clear')
  await bytes('walk.zaojing',await page.evaluate(()=>window.lab.save()))
  const fps=24,count=120
  const route=Array.from({length:count},(_,i)=>({view:camera(scene.view,scene.end,i/(count-1)),seconds:i/fps}))
  const report={worldId:world.id,fps,route}
  for(const mode of ['old','all']){
    await mkdir(join(output,mode),{recursive:true})
    const frames=[]
    await page.evaluate(({view,mode})=>window.lab.pose(view,0,mode),{view:scene.view,mode})
    const frame=({view,seconds})=>page.evaluate(({view,mode,seconds})=>{
      const lab=window.lab
      const ms=lab.pose(view,seconds,mode)
      const measured=lab.meter.read(false,true)
      return {ms,measured,png:lab.png()}
    },{view,mode,seconds})
    for(const [i,c] of route.entries()){
      const {png,...fields}=await frame(c)
      if(i===0){fields.measured.frameDelta=null;fields.measured.jumps=null}
      await bytes(mode+'/'+String(i).padStart(4,'0')+'.png',png)
      frames.push({...fields,sha:sha(png)})
      if(i%24===0)console.log(mode,i,fields.ms)
    }
    const repeat=[]
    for(const i of [0,30,60,90,119])repeat.push({i,same:sha((await frame(route[i])).png)===frames[i].sha})
    report[mode]={frames,repeat}
    await save('walk.json',report)
  }
  execFileSync('ffmpeg',['-n','-loglevel','error','-framerate',String(fps),'-i','old/%04d.png',
    '-framerate',String(fps),'-i','all/%04d.png','-filter_complex','[0:v][1:v]hstack=inputs=2',
    '-pix_fmt','yuv420p','-c:v','libx264','-threads','4','-crf','15','-movflags','+faststart','compare.mp4'],{cwd:output})
}
const motion=process.argv.includes('--walk')
await run('tests/lookdev/stage.ts',motion?640:960,motion?360:540,motion?walk:stills)
