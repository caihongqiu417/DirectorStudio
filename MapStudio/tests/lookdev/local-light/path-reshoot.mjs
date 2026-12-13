import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { serve } from './serve.mjs'

/** Replay the original authored path verbatim. Reuse its cached previous
 * beauty frames. Rerender both ID passes, so intermediate occluders are
 * counted even on frames that the first experiment did not measure. */
const out=resolve(process.argv[2]),summary=JSON.parse(await readFile(join(out,'sightline-comparison.json')))
const previous=summary.original,source=JSON.parse(await readFile(join(previous,'walk-compare.json')))
const frames=source.shots
assert.equal(frames.length,source.count)
const dir=join(out,'tour-after');await mkdir(dir,{recursive:true})
process.env.TEMP=process.env.TMP=process.env.TMPDIR=out
const root=await mkdtemp(join(out,'path-profile-'))
const {server,url}=await serve()
let ctx
const reference=[],measurements={}
const bitcounts=Array.from({length:256},(_,k)=>k.toString(2).replaceAll('0','').length)
try{
  ctx=await chromium.launchPersistentContext(root,{executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless:true,viewport:{width:832,height:468},args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking']})
  const page=ctx.pages()[0]
  page.setDefaultTimeout(180000)
  await page.goto(url);await page.waitForFunction(()=>window.localStudy)
  const device=await page.evaluate(()=>{
    const v=window.localStudy.studio.viewport
    v.paused=true
    const gl=v.gl.getContext();return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  })
  assert.match(device,/SwiftShader/i)
  await page.addStyleTag({content:'.ll-stage{position:fixed;inset:0;z-index:2}.ll-camera,.ll-pen{display:none}'})
  for(const project of ['gallery-before','previous','gallery-lit']){
    const baseline=project==='gallery-before'
    measurements[project]=[]
    await page.locator('input[type=file]').setInputFiles(join(out,project+'.zaojing'))
    await page.waitForFunction(()=>!document.querySelector('#ll-prompt').disabled)
    for(const [frame,view] of frames.entries()){
      const r=await page.evaluate(({view,seconds,project})=>{
        const v=window.localStudy.studio.viewport,base=project==='gallery-before'
        v.renderAt(view,seconds,'beauty')
        const f=v.measure(view),size=Math.ceil(f.width*f.height/8),bits=new Uint8Array(2*size)
        const lights=new Set(v.active.site.objects.filter(n=>n.body.kind==='light').map(n=>f.keys.indexOf(n.id)))
        const subject=f.keys.indexOf('figure')
        let rgb
        const linear=Array.from({length:256},(_,j)=>{const c=j/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4})
        if(base){
          const surface=document.createElement('canvas');surface.width=f.width;surface.height=f.height
          const ctx=surface.getContext('2d');ctx.drawImage(v.canvas,0,0);rgb=ctx.getImageData(0,0,f.width,f.height).data
        }
        for(let i=0;i<f.width*f.height;i++){
          const j=4*i,id=f.id[j]+256*f.id[j+1]+65536*f.id[j+2]
          if(base){
            if(id===subject)bits[i>>3]|=1<<(i%8)
            const depth=f.depth[j]+256*f.depth[j+1]+65536*f.depth[j+2]
            if(id!==subject&&(depth===0||depth>8000)&&
              .2126*linear[rgb[j]]+.7152*linear[rgb[j+1]]+.0722*linear[rgb[j+2]]>=.72)bits[size+(i>>3)]|=1<<(i%8)
          }else if(lights.has(id)){
            bits[i>>3]|=1<<(i%8)
            const depth=f.depth[j]+256*f.depth[j+1]+65536*f.depth[j+2]
            if(depth>0&&depth<=8000)bits[size+(i>>3)]|=1<<(i%8)
          }
        }
        let s='';for(let i=0;i<bits.length;i+=4096)s+=String.fromCharCode(...bits.subarray(i,i+4096))
        return {mask:btoa(s),jpeg:project==='gallery-lit'?v.canvas.toDataURL('image/jpeg',.94):undefined}
      },{view,project,seconds:frame/source.fps})
      const bits=Buffer.from(r.mask,'base64')
      if(baseline){reference.push(bits);continue}
      let subject=0,covered=0,bright=0,brightCovered=0
      const size=bits.length/2,original=reference[frame]
      for(let i=0;i<size;i++){
        subject+=bitcounts[original[i]];covered+=bitcounts[original[i]&bits[i]]
        bright+=bitcounts[original[size+i]];brightCovered+=bitcounts[original[size+i]&bits[size+i]]
      }
      measurements[project].push({frame,seconds:frame/source.fps,subject,covered,subjectCoveredFraction:subject?covered/subject:null,
        bright,brightCovered,brightCoveredFraction:bright?brightCovered/bright:null})
      if(r.jpeg)await writeFile(join(dir,String(frame).padStart(4,'0')+'.jpg'),Buffer.from(r.jpeg.split(',')[1],'base64'))
    }
  }
  for(const [original,video] of [['tour-before','unlit-to-revised.mp4'],['tour-after','previous-to-revised.mp4']]){
    execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-framerate',String(source.fps),'-i',join(previous,original,'%04d.jpg'),
      '-framerate',String(source.fps),'-i',join(dir,'%04d.jpg'),'-filter_complex','hstack=inputs=2,format=yuv420p',
      '-frames:v',String(frames.length),'-c:v','libx264','-preset','fast','-crf','17','-movflags','+faststart',join(out,video)],{windowsHide:true})
  }
  const sampled=source.occlusion.map(m=>({frame:m.frame,expectedHidden:m.hiddenByLampPixels,measuredHidden:measurements.previous[m.frame].covered,
    expectedSubject:m.originalPixels,measuredSubject:measurements.previous[m.frame].subject}))
  await writeFile(join(out,'path-comparison.json'),JSON.stringify({fps:source.fps,seconds:source.seconds,sampled,
    shots:frames,measurements,renderer:device,leftPreviousImages:join(previous,'tour-after'),rightNewImages:dir},null,2))
  for(const key of ['previous','gallery-lit']){
    const rows=measurements[key]
    const peak=(prop)=>rows.reduce((a,b)=>(b[prop]??0)>(a[prop]??0)?b:a)
    console.log(key,'主体最坏帧',JSON.stringify(peak('subjectCoveredFraction')),'亮背景最坏帧',JSON.stringify(peak('brightCoveredFraction')))
  }
}finally{await ctx?.close();server.close();server.closeAllConnections()}
