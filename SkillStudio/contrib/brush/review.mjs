import {chromium} from 'playwright-core'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const cast=process.argv.includes('--cast')
const dir=join(homedir(),'Documents','SkillStudioDev','contrib','brush',cast?'cast':'')
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:1350,height:760}})
 await page.goto('http://127.0.0.1:49164')
 if(cast){
  await page.locator('#actors').click()
  await page.waitForFunction(()=>document.querySelector('#actors').disabled&&document.querySelector('#status').textContent.includes('粒子'))
  await page.waitForFunction(()=>performance.getEntriesByType('resource').some(e=>e.name.endsWith('ember.glb')&&e.responseEnd>0))
 }
 const pad=await page.locator('#pad').boundingBox()
 const results=[]
 for(let shape=0;shape<2;shape++){
  await page.locator('#example').selectOption({index:shape})
  if(!shape){
   const p=[[32,102],[76,35],[100,73],[143,18],[154,66],[237,43],[178,109]]
   await page.mouse.move(pad.x+p[0][0],pad.y+p[0][1]);await page.mouse.down()
   for(const [x,y] of p.slice(1))await page.mouse.move(pad.x+x,pad.y+y)
   await page.mouse.up()
  }
  await page.locator('#beats').fill(shape?'0,.54,1':'0,.33,.72')
  await page.locator('#try').click();await page.locator('#accept').click()
  const file=join(dir,'edit-'+shape+'.brush.json')
  const dl=page.waitForEvent('download');await page.locator('#save').click();await (await dl).saveAs(file)
  await page.locator('#open').setInputFiles(file)
  await page.waitForFunction(r=>JSON.parse(document.querySelector('#source').value).rhythm.join()===r,JSON.parse(await readFile(file)).rhythm.join())
  if(cast){
   const dl=page.waitForEvent('download');await page.locator('#project').click()
   await (await dl).saveAs(join(dir,'edit-'+shape+'.skillproject'))
  }
  const frames=Number(await page.locator('#frame').getAttribute('max'))+1
  for(let view=0;view<(cast?5:4);view++){
   if(view===4)await page.locator('#effects').click()
   if(view===3)await page.locator('#move').click()
   await page.locator('#camera').selectOption({index:view===4?0:view%3})
   const folder=join(dir,shape+'-'+view);await mkdir(folder,{recursive:true})
   let maxY=0,clipped=0,calls=0
   for(let f=0;f<frames;f++){
    const r=await page.evaluate(f=>{
     const frame=document.querySelector('#frame');frame.value=f;frame.dispatchEvent(new Event('input'))
     const c=document.querySelector('#screen'),tmp=document.createElement('canvas')
     tmp.width=c.width;tmp.height=c.height;const ctx=tmp.getContext('2d');ctx.drawImage(c,0,0)
     const d=ctx.getImageData(0,0,c.width,c.height).data
     let y=0,white=0;for(let i=0;i<d.length;i+=4){y=Math.max(y,(.2126*d[i]+.7152*d[i+1]+.0722*d[i+2])/255);if(Math.min(d[i],d[i+1],d[i+2])>=250)white++}
     return {png:c.toDataURL().split(',')[1],y,white,calls:Number(document.querySelector('#status').textContent.match(/绘制 (\d+)/)[1])}
    },f)
    maxY=Math.max(maxY,r.y);clipped+=r.white;calls=Math.max(calls,r.calls)
    await writeFile(join(folder,String(f).padStart(3,'0')+'.png'),Buffer.from(r.png,'base64'))
   }
   assert(view===4?calls===0:calls===2);if(!cast)assert.equal(clipped,0)
   const enc=spawnSync('ffmpeg',['-loglevel','error','-y','-framerate','30','-i',join(folder,'%03d.png'),'-pix_fmt','yuv420p',join(dir,shape+'-'+view+'.mp4')])
   assert.equal(enc.status,0,enc.stderr?.toString());results.push({shape,view,frames,maxY,clipped,calls})
   if(view===3)await page.locator('#move').click()
   if(view===4)await page.locator('#effects').click()
  }
 }
 await writeFile(join(dir,'metrics.json'),JSON.stringify(results,null,2));console.log(results)
}finally{await browser.close()}
