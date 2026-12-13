import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {projectSchema} from '../../sdk/document.js'
import {readings} from './readings.js'
import {compileScore} from './index.js'

const dir=join(homedir(),'Documents','SkillStudioDev','contrib','score')
const path=(file)=>join(dir,file)
const root='http://127.0.0.1:49231/'
const frames=120,fps=30
const bundle=(await build({entryPoints:[new URL('review.ts',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')],
  bundle:true,write:false,platform:'browser'})).outputFiles[0].text
const write=(file,x)=>writeFileSync(path(file),JSON.stringify(x,null,2))
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader',
  '--disable-background-timer-throttling','--disable-accelerated-video-decode']})
function audio(name,events){
  const samples=Buffer.alloc(48000*frames/fps*2)
  for(const e of events)if(e.channel==='audio'){
    for(let i=0;i<30000;i++){
      const t=i/48000,f=e.name==='pulse'?330:880
      const sound=(Math.sin(t*f*2*Math.PI)+Math.sin(t*f*3*Math.PI)*.45)*Math.exp(-8*t)*Math.min(1,200*t)
      const offset=2*(1600*e.frame+i)
      if(offset<samples.length)samples.writeInt16LE(Math.round(22000*Number(e.params.volume)*sound),offset)
    }
  }
  writeFileSync(path(name+'.pcm'),samples)
}
try{
  const page=await browser.newPage()
  page.on('pageerror',error=>console.error(error))
  await page.route('**/*',route=>{
    const file=route.request().url().slice(root.length)
    if(!file)return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8><body></body>'})
    if(!['runtime.wasm','actors/astral.glb','actors/ember.glb'].includes(file))return route.abort()
    return route.fulfill({body:readFileSync(new URL('../../public/'+file,import.meta.url)),contentType:'application/octet-stream'})
  })
  await page.goto(root)
  await page.addScriptTag({content:bundle})
  console.log(browser.version(),await page.evaluate(()=>{
    const gl=document.createElement('canvas').getContext('webgl2')
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  }))
  const compare=process.argv[2]==='readings'
  const reopen=process.argv[2]==='reopen'
  const sample=suffix=>JSON.parse(readFileSync(new URL('./sample/echo.'+suffix,import.meta.url),'utf8'))
  const variants=reopen?[{name:'reopen',views:['fixed','play'],project:sample('skillproject')}]:compare?readings():[{name:'after',views:['fixed','play','reverse']},{name:'before',views:['play']},{name:'moved',views:['fixed','play','reverse']}]
  for(const {name,views,project:edited,inputs} of variants){
    if(edited)write(name+'.skillproject',edited)
    if(!compare&&process.argv[2]&&name!==process.argv[2])continue
    const project=projectSchema.parse(JSON.parse(readFileSync(path(name+'.skillproject'),'utf8')))
    const {events,score,options,origin}=await page.evaluate(async a=>{
      const {events,score,options,origin}=window.clip=await window.prepare(...a)
      return {events,score,options,origin}
    },[project,compare?46:name==='before'?12:34,inputs??[{frame:56,kind:'key',name:'Q'}],reopen?{score:sample('score.json'),options:sample('inputs.json')}:null])
    if(compare){
      const hit=options.inputs.some(e=>e.kind==='collision')
      assert.equal(hit,!name.endsWith('miss'))
      assert.equal(events.some(e=>e.channel==='recall'),hit&&name!=='cut')
    }
    console.log(name,origin,events.map(e=>e.frame+':'+e.node).join(' '))
    write(name+'.rig.score.json',score);write(name+'.rig.inputs.json',options)
    write(name+'.rig.events.json',events);write(name+'.rig.origin.json',origin)
    assert.equal(JSON.stringify(compileScore(score,options).events),JSON.stringify(events))

    for(const view of views){
      if(process.argv[3]&&view!==process.argv[3])continue
      const file=name+'-'+view
      audio(name,events.filter(e=>view!=='fixed'&&(view!=='single'||e.params?.part)))
      const proc=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-vcodec','mjpeg','-framerate','30','-i','pipe:0',
        '-f','s16le','-ar','48000','-ac','1','-i',path(name+'.pcm'),'-threads','3','-c:v','libx264','-preset','veryfast','-crf','16',
        '-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',path(file+'.mp4')],{windowsHide:true,stdio:['pipe','ignore','inherit']})
      const exit=once(proc,'exit')
      for(let f=0;f<frames;f++){
        const data=Buffer.from(await page.evaluate(([f,v])=>window.clip.draw(f,v),[f,view]),'base64')
        if([0,21,33,39,55,56,62,71,88,119].includes(f))writeFileSync(path(file+'-'+f+'.jpg'),data)
        if(!proc.stdin.write(data))await once(proc.stdin,'drain')
      }
      proc.stdin.end()
      assert.equal((await exit)[0],0)
      write(file+'.frames.json',await page.evaluate(()=>window.clip.log.splice(0)))
      console.log(file,'OK')
    }
    await page.evaluate(()=>window.clip.dispose())
  }
}finally{await browser.close()}
