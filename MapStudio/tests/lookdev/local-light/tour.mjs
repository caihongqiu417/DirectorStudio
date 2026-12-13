import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { serve } from './serve.mjs'

// Cached viewport tour. Each render is evaluated at an authored frame time;
// host rendering latency is measured separately from the MP4 frame rate.
const out=resolve(process.argv[2]),fps=24,count=72
const profile=await mkdtemp(join(out,'tour-profile-'))
process.env.TMP=process.env.TEMP=process.env.TMPDIR=out
const {server,url}=await serve()
let ctx
const timings=[],occlusion=[],originalMasks=new Map()
try{
  ctx=await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:832,height:468},
    executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking']})
  const page=ctx.pages()[0]
  page.setDefaultTimeout(180000)
  await page.goto(url);await page.waitForFunction(()=>!!window.localStudy)
  const renderer=await page.evaluate(()=>{
    const v=window.localStudy.studio.viewport
    v.paused=true
    const gl=v.gl.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
    return gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
  })
  assert.match(renderer,/SwiftShader/i)
  await page.addStyleTag({content:'.ll-stage{position:fixed;inset:0;z-index:2}.ll-camera,.ll-pen{display:none}'})
  // Approach from the entrance, follow the frontage, turn toward the outside.
  const stops=[{eye:[2.9,1.93,4.5],target:[0,1.48,-.25]},
    {eye:[1.95,1.71,2.85],target:[.02,1.44,-.21]},
    {eye:[.75,1.68,1.68],target:[0,1.3,-.28]},
    {eye:[-1.37,1.68,1.31],target:[.64,1.25,2.28]}]
  const frames=Array.from({length:count},(_,i)=>{
    const step=3*i/(count-1),k=Math.min(2,Math.floor(step)),t=step-k
    const lerp=p=>stops[k][p].map((x,j)=>x+t*(stops[k+1][p][j]-x))
    return {eye:lerp('eye'),target:lerp('target'),aspect:832/468,fov:51}
  })
  for(const [suffix,project] of [['before','gallery-before'],['after','gallery-lit']]){
    await page.locator('input[type=file]').setInputFiles(join(out,project+'.zaojing'))
    await page.waitForFunction(()=>!document.querySelector('#ll-prompt').disabled)
    const moved=await page.evaluate(()=>window.localStudy.studio.session.world.nodes.length)
    assert.ok(moved>0)
    const dir=join(out,'tour-'+suffix)
    await mkdir(dir,{recursive:true})
    for(const [frame,view] of frames.entries()){
      const rendered=await page.evaluate(({frame,view,fps})=>{
        const v=window.localStudy.studio.viewport,start=performance.now()
        v.renderAt(view,frame/fps,'beauty')
        const data=v.canvas.toDataURL('image/jpeg',.94)
        const ms=performance.now()-start
        let mask
        // Review every sixth film frame. Bit planes retain overlap at the same
        // screen pixel, separately for the statue and visible authored lights.
        if(frame%6===0||frame===71){
          const f=v.measure(view),n=f.width*f.height,bytes=Math.ceil(n/8)
          const bits=new Uint8Array(bytes*2),subject=f.keys.indexOf('figure')
          const lights=new Set(v.active.site.objects.filter(o=>o.body.kind==='light').map(o=>f.keys.indexOf(o.id)))
          for(let i=0;i<n;i++){
            const offset=i*4,k=f.id[offset]+256*f.id[offset+1]+65536*f.id[offset+2]
            if(k===subject)bits[i>>3]|=1<<(i%8)
            if(lights.has(k))bits[bytes+(i>>3)]|=1<<(i%8)
          }
          let s=''
          for(let i=0;i<bits.length;i+=4096)s+=String.fromCharCode(...bits.subarray(i,i+4096))
          mask=btoa(s)
        }
        return {data,ms,mask}
      },{view,frame,fps})
      await writeFile(join(dir,String(frame).padStart(4,'0')+'.jpg'),Buffer.from(rendered.data.split(',')[1],'base64'))
      timings.push({suffix,frame,ms:rendered.ms})
      if(rendered.mask){
        const bits=Buffer.from(rendered.mask,'base64'),bytes=bits.length/2
        if(suffix==='before')originalMasks.set(frame,bits.subarray(0,bytes))
        else{
          const prior=originalMasks.get(frame)
          let originalPixels=0,hiddenByLampPixels=0
          for(let i=0;i<bytes;i++){
            const blocked=prior[i]&~bits[i]&bits[bytes+i]
            for(let j=0;j<8;j++){
              originalPixels+=(prior[i]>>j)&1
              hiddenByLampPixels+=(blocked>>j)&1
            }
          }
          occlusion.push({frame,seconds:frame/fps,originalPixels,hiddenByLampPixels,
            hiddenFraction:originalPixels?hiddenByLampPixels/originalPixels:null})
        }
      }
    }
  }
  execFileSync('ffmpeg',['-loglevel','error','-y','-framerate',String(fps),'-i','tour-before/%04d.jpg',
    '-framerate',String(fps),'-i','tour-after/%04d.jpg','-filter_complex','hstack=inputs=2,format=yuv420p',
    '-frames:v',String(count),'-c:v','libx264','-preset','fast','-crf','17','-movflags','+faststart','walk-compare.mp4'],{cwd:out,windowsHide:true})
  await writeFile(join(out,'walk-compare.json'),JSON.stringify({fps,count,seconds:count/fps,width:1664,height:468,renderer,
    left:'gallery-before.zaojing',right:'gallery-lit.zaojing',shots:frames,timings,occlusion},null,2))
}finally{await ctx?.close();server.close();server.closeAllConnections()}
