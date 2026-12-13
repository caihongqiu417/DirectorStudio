import { start,base } from './driver.mjs'
const {browser,page,errors,snap}=await start(1440,860)
try{
  await page.goto(base+'/bench.html')
  await page.waitForFunction(()=>typeof window.viewport?.renderAt==='function',null,{timeout:60000})
  await page.waitForTimeout(2200)
  const info=()=>page.evaluate(()=>{
    const v=window.viewport
    const gl=v.gl.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
    const bad=[],parts=[]
    v.active.scene.traverse(o=>{
      const a=o.geometry?.attributes.position
      if(a&&a.array.some(x=>!Number.isFinite(x)))bad.push([o.name,o.parent.name,a.array.findIndex(x=>!Number.isFinite(x))])
      if(o.isInstancedMesh)parts.push([o.name,o.count,Math.round(o.geometry.index?.count/3)])
    })
    const r=v.pick([.5,.5])
    return {bad,hit:r,parts:parts.slice(0,9),gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL), fps:v.fps, memory:v.gl.info.memory}
  })
  console.log(await info())
  await snap('bench')
  await page.evaluate(()=>window.viewport.look({eye:[-1,1.7,7.8],target:[1,2.8,-5],aspect:1.6,fov:54}))
  await page.waitForTimeout(900)
  await snap('street')
  console.log(await info())
  if(errors.length)process.exitCode=1
}finally{await browser.close()}
