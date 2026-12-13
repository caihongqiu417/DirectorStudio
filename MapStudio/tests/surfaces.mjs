import {start,base,reports} from './driver.mjs'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const {browser,page,errors}=await start(1280,800)
try{
  await page.goto(base+'/bench.html')
  await page.waitForFunction(()=>window.viewport?.isReady,null,{timeout:90000})
  const data=await page.evaluate(()=>{
    const v=window.viewport
    const rect=(x,y,d)=>[[x-d,y-d],[x+d,y-d],[x+d,y+d],[x-d,y+d]]
    const facade=v.traceObjects([[.5,.48],[.5,.55]],'brush')
    const view=v.view()
    const select=(view)=>v.traceObjects(rect(.5,.5,.012),'loop',view).surface.ids
    const front=select(view)
    v.look({eye:[-2.3,13,2],target:[-2.3,0,2],ortho:11,fov:50,aspect:1.6})
    const bridge=select()
    const replay=select(view)
    const mixed=select({eye:[-8,1,2],target:[-5,0,2],fov:60,aspect:1.6})
    const deck=v.active.site.ground.roads.get('bridge')
    const [x,z]=deck.curve.at(.65).point
    const y=v.active.site.ground.roadHeight(deck,.65)
    const below=select({eye:[x,y-.12,z],target:[x+.2,y-1,z],fov:60,aspect:1.6})
    const layers=v.measure()
    const counts={}
    for(let i=0;i<layers.id.length;i+=4){
      const k=layers.id[i]+layers.id[i+1]*256+layers.id[i+2]*65536
      counts[layers.keys[k]??k]=(counts[layers.keys[k]??k]??0)+1
    }
    return {front,bridge,replay,below,mixed,facade,counts}
  })
  console.log(data)
  await writeFile(join(reports,'surfaces.json'),JSON.stringify(data,null,2))
  assert.deepEqual(data.front,['home'])
  assert.deepEqual(data.replay,data.front)
  assert.deepEqual(data.bridge,['bridge'])
  assert.deepEqual(new Set(data.mixed),new Set(['bridge','water']))
  assert.deepEqual(data.below,['water'])
  assert.deepEqual(data.facade.surface.ids,['home'])
  assert.ok(data.facade.surface.samples.every(p=>p[1]>1))
  assert.deepEqual(errors,[])
}finally{await browser.close()}
