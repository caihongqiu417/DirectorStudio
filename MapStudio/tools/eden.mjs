/** Local EdenLive 5B recording exporter. The editor and model are separate.
 * Usage: node tools/eden.mjs project.zaojing tour.json recipe.json NEW_FOLDER */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { strToU8, zipSync } from 'fflate'

export const width=1280,height=704,fps=24
const hash=b=>createHash('sha256').update(b).digest('hex')
const json=x=>JSON.stringify(x,null,2)+'\n'
const field=s=>'"'+s.replaceAll('"','""')+'"'
const triple=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)
const text=s=>typeof s==='string'&&s.trim()&&!/[\r\n\0]/.test(s)

/** Match the 5B profile's 4-frame VAE reduction and three latents per
 * denoising chunk. The very first latent decodes to one display frame. */
export function recording(tour,recipe){
  const {trajectory:source}=tour
  const {id,start=0,seconds,staticPrompt,dynamicPrompts=[]}=recipe
  assert.ok(typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id)&&
    !/^(frames|con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(id),'Invalid recording id')
  assert.ok(text(staticPrompt),'A single-line staticPrompt is required')
  assert.ok(Array.isArray(source)&&source.length>1&&Number.isFinite(tour.fps)&&tour.fps>0,'Missing camera track')
  for(const [i,{time,view}] of source.entries()){
    assert.ok(Number.isFinite(time)&&(!i||time>source[i-1].time),'Timestamps must increase')
    assert.ok(view&&!view.ortho&&triple(view.eye)&&triple(view.target)&&Number.isFinite(view.fov)&&view.fov>0&&view.fov<180&&
      Number.isFinite(view.aspect)&&view.aspect>0,'Expected perspective camera')
  }
  assert.ok(Number.isFinite(start)&&start>=source[0].time&&Number.isFinite(seconds)&&seconds>0,'Invalid interval')
  const end=source.at(-1).time+1/tour.fps
  assert.ok(start+seconds<=end+1e-7,'Requested interval exceeds track')
  const length=12*Math.floor((Math.floor(seconds*fps+1e-7)+3)/12)-3
  assert.ok(length>=9,'At least one three-latent chunk is required')
  const durationMs=length*1000/fps
  assert.ok(Number.isInteger(durationMs)&&Array.isArray(dynamicPrompts))
  let last=0
  for(const e of dynamicPrompts){
    assert.ok(Number.isInteger(e.startMs)&&Number.isInteger(e.endMs)&&e.startMs>=last&&e.startMs<e.endMs&&
      e.endMs<=durationMs&&text(e.text),'Event must be ordered inside the encoded clip')
    last=e.endMs
  }
  const aspect=width/height
  let right=1
  const frames=Array.from({length},(_,i)=>{
    const time=start+i/fps
    while(right<source.length-1&&source[right].time<time)right++
    const a=source[right-1],b=source[right]
    const fraction=Math.min(1,(time-a.time)/(b.time-a.time))
    const mix=(x,y)=>x+(y-x)*fraction
    const point=k=>a.view[k].map((x,j)=>mix(x,b.view[k][j]))
    const eye=point('eye'),target=point('target')
    assert.ok(Math.hypot(...eye.map((v,j)=>target[j]-v))>1e-6,'Degenerate camera direction')
    // A centre crop keeps the short side inside the original field of view.
    // Render directly at this projection so the two passes share pixel centres.
    const sourceFov=mix(a.view.fov,b.view.fov)
    const crop=Math.min(1,mix(a.view.aspect,b.view.aspect)/aspect)
    const fov=360/Math.PI*Math.atan(Math.tan(sourceFov*Math.PI/360)*crop)
    return {time,view:{eye,target,fov,aspect},source:[right-1,right,fraction]}
  })
  const prompts={durationMs,staticPrompt,dynamicPrompts:dynamicPrompts.map(({startMs,endMs,text})=>({startMs,endMs,text}))}
  const manifest='id,prompt,proxy_video,first_frame\n'+[id,field(staticPrompt),id+'/recording.mp4',id+'/cover.png'].join(',')+'\n'
  return {id,frames,prompts,manifest}
}

export async function exportEden(project,track,config,destination){
  const [src,rawTour,rawRecipe]=await Promise.all([project,track,config].map(p=>readFile(p)))
  const parse=b=>JSON.parse(b.toString('utf8').replace(/^\uFEFF/,''))
  const tour=parse(rawTour),recipe=parse(rawRecipe)
  const {id,frames,prompts,manifest}=recording(tour,recipe)
  const output=resolve(destination)
  const {start,base}=await import('../tests/driver.mjs')
  const url=new URL('/sequence.html',base)
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&['http:','https:'].includes(url.protocol),'Local editor only')
  await mkdir(output)
  await mkdir(join(output,'frames'))
  await mkdir(join(output,id))
  const files={}
  async function keep(key,value){
    files[key]=typeof value==='string'?strToU8(value):value
    await writeFile(join(output,key),files[key],{flag:'wx'})
  }
  const t0=performance.now()
  const {browser,page,errors}=await start(width,height)
  let world
  try{
    await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
    await page.goto(url.href)
    await page.waitForFunction(()=>!!window.sequence)
    world=await page.evaluate(data=>window.sequence.load(data),src.toString('base64'))
    for(const [i,{view,time}] of frames.entries()){
      const sample=await page.evaluate(({view,time,first})=>{
        const v=window.sequence.viewport
        function render(pass){
          v.renderAt(view,time,pass)
          if(v.canvas.width!==1280||v.canvas.height!==704)throw Error('Unexpected drawing buffer dimensions')
          return v.canvas.toDataURL('image/png').split(',')[1]
        }
        return {proxy:render('block'),cover:first?render('beauty'):null}
      },{view,time,first:i===0})
      const block=Buffer.from(sample.proxy,'base64')
      await writeFile(join(output,'frames',String(i).padStart(5,'0')+'.png'),block,{flag:'wx'})
      if(!i){
        await keep(id+'/first-frame.png',block)
        await keep(id+'/cover.png',Buffer.from(sample.cover,'base64'))
      }
      if(errors.length)throw Error(errors.join('\n'))
      if(!i||(i+1)%60===0||i===frames.length-1)console.log('Captured',i+1,'/',frames.length)
    }
  }finally{await browser.close()}
  const t1=performance.now()
  execFileSync('ffmpeg',['-nostdin','-v','error','-n','-framerate',String(fps),'-i','frames/%05d.png',
    '-frames:v',String(frames.length),'-c:v','libx264','-threads','4','-preset','veryfast','-crf','14',
    '-pix_fmt','yuv420p','-video_track_timescale','24000','-movflags','+faststart',id+'/recording.mp4'],
    {cwd:output,windowsHide:true})
  files[id+'/recording.mp4']=await readFile(join(output,id,'recording.mp4'))
  await keep('manifest.csv',manifest)
  await keep(id+'/prompts.json',json(prompts))
  await keep(id+'/prompts.txt',[prompts.staticPrompt,...prompts.dynamicPrompts.map(e=>
    '['+(e.startMs/1000).toFixed(3)+'–'+(e.endMs/1000).toFixed(3)+' s] '+e.text)].join('\n')+'\n')
  const bundle=zipSync(files,{level:0})
  await writeFile(join(output,'eden-input.zip'),bundle,{flag:'wx'})
  const report={id,world:world.id,width,height,fps,frames:frames.length,durationMs:prompts.durationMs,sourceFps:tour.fps,
    projectSHA256:hash(src),tourSHA256:hash(rawTour),zipSHA256:hash(bundle),
    files:Object.fromEntries(Object.entries(files).map(([k,b])=>[k,hash(b)])),
    captureSeconds:(t1-t0)/1000,encodeAndPackSeconds:(performance.now()-t1)/1000}
  await writeFile(join(output,'capture.json'),json(report))
  await writeFile(join(output,'cameras.json'),json(frames))
  await writeFile(join(output,'recipe.json'),json({id,start:frames[0].time,seconds:recipe.seconds,
    staticPrompt:prompts.staticPrompt,dynamicPrompts:prompts.dynamicPrompts}))
  console.log(report)
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(process.argv.length!==6)throw Error('Usage: node tools/eden.mjs project.zaojing tour.json recipe.json NEW_FOLDER')
  await exportEden(...process.argv.slice(2))
}
