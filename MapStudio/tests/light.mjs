import {start,base,reports} from './driver.mjs'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const {page,errors,browser}=await start(1600,900)
const frames={}
async function shoot(name,cam,source='sequence'){
  const {png,...info}=await page.evaluate(({cam,source})=>{
    const view=source==='sequence'?window.sequence.viewport:window.viewport
    view.paused=true
    const config={fov:47,aspect:16/9,...cam}
    view.renderAt(config,4,'beauty')
    const c=document.createElement('canvas')
    c.width=view.canvas.width;c.height=view.canvas.height
    const ctx=c.getContext('2d')
    ctx.drawImage(view.canvas,0,0)
    const bytes=ctx.getImageData(0,0,c.width,c.height).data
    const histogram=new Uint32Array(256)
    let delta=0,chroma=0,clipped=0,black=0
    for(let i=0;i<bytes.length;i+=4){
      const r=bytes[i],g=bytes[i+1],b=bytes[i+2]
      const y=Math.round(.2126*r+.7152*g+.0722*b)
      histogram[y]++
      const max=Math.max(r,g,b),min=Math.min(r,g,b)
      delta+=max-min;chroma+=max-min>=65?1:0
      if(min>=251)clipped++
      if(max<=8)black++
    }
    const n=bytes.length/4
    const p=f=>{let sum=0;return histogram.findIndex(x=>(sum+=x)>=f*n)}
    return {png:c.toDataURL().split(',')[1],view:config,
      luma:[.05,.5,.95].map(p),range:p(.95)-p(.05),chroma:delta/n,rich:chroma/n,clipped:clipped/n,black:black/n,
      geometry:view.gl.info.render.triangles}
  },{cam,source})
  frames[name]=info
  await writeFile(join(reports,name+'.png'),Buffer.from(png,'base64'))
  await writeFile(join(reports,'light.json'),JSON.stringify(frames,null,2))
  console.log(name,info.luma,info.chroma.toFixed(1),info.rich.toFixed(3),info.clipped.toFixed(5),info.black.toFixed(5))
}
try{
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  const load=async file=>page.evaluate(data=>window.sequence.load(data),(await readFile(file)).toString('base64'))
  const {cameras}=await load(process.argv[2])
  await shoot('porch',cameras[0].view)
  await shoot('approach',{eye:[-2,1.55,18],target:[.2,2,-2],fov:45})
  await shoot('rear',{eye:[1.1,2.3,-13.5],target:[0,2.4,-3],fov:58})
  await shoot('inside',{eye:[0,1.98,-2],target:[-1.9,1.92,-7],fov:72})
  await shoot('side',{eye:[-10,2.1,6],target:[-.9,2,-3],fov:53})
  if(!process.env.QUICK){
    if(process.argv[3]){
      const other=await load(process.argv[3])
      for(const [i,c] of other.cameras.entries())await shoot('other'+i,c.view)
    }
    await page.goto(base+'/bench.html')
    await page.waitForFunction(()=>typeof window.viewport?.renderAt==='function',null,{timeout:90000})
    await shoot('valley',{eye:[4,4,15],target:[0,3,-5],fov:49},'bench')
    await shoot('street',{eye:[-1,1.7,7.8],target:[1,2.8,-5],fov:54},'bench')
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
