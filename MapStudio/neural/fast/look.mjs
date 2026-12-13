import {readFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'

export async function reviewLook({page,review,out,save,keep,stats,short}){
  await page.waitForFunction(()=>window.look)
  const device=await page.evaluate(()=>window.live.device)
  console.log(device)
  assert.doesNotMatch(device,/SwiftShader|Basic Render/)
  const count=short?8:97
  for(const [name,path] of [['arch','NeuralStream-1213/ui4/arch.zaojing'],['garden','pattern-ui03/garden.zaojing']]){
    const bytes=(await readFile(join(review,path))).toString('base64')
    const {saved,edit,frames}=await page.evaluate(args=>window.look.setup(...args),[bytes,name==='arch'])
    if(saved)await keep('reopened.zaojing',saved)
    const changes={}
    for(const [key,{src,dst,...timings}] of Object.entries(frames)){
      changes[key]=timings
      await keep(name+'-'+key+'-src.png',src)
      await keep(name+'-'+key+'-dst.png',dst)
    }
    if(saved){
      for(const k of ['src','dst']){
        assert(frames.candidate[k]!==frames.swap[k])
        assert(frames.candidate[k]===frames.restored[k]&&frames.restored[k]===frames.reopened[k])
      }
    }
    const report={path,edit,changes,device}
    for(const source of ['surface','lit','beauty','predict','local']){
      const start=Date.now()
      const rows=await page.evaluate(args=>window.look.timing(...args),[source,count])
      const end=Date.now()
      const times=rows.slice(1).map(r=>r.end-r.start).sort((a,b)=>a-b)
      const total=[.5,.95,.99].map(q=>times[Math.ceil(times.length*q)-1])
      const missed=rows.filter(r=>r.end>r.due+1000/24).map(r=>r.i)
      const metrics=source==='predict'?stats(rows):{total,first:rows[0].end-rows[0].start}
      // In this test the calibrated seed blocks scheduling, so also report
      // throughput among predicted pictures alone.
      if(source==='predict'||source==='local')metrics.afterSeedFps=1000*(rows.length-2)/(rows.at(-1).end-rows[1].end)
      report[source]={rows,start,end,stats:metrics,missed}
      console.log(name,source,metrics,'missed',missed.length)
      await save(name+'.json',report)
    }
    await mkdir(join(out,name))
    const track=[]
    for(let i=0;i<count;i++){
      const {view,map,...frames}=await page.evaluate(i=>window.look.record(i),i)
      if(map)await keep(name+'/map.f32',map)
      track.push(view)
      for(const [which,data] of Object.entries(frames))await keep(name+'/'+i+'-'+which+'.png',data)
    }
    await save(name+'/track.json',track)
    const data=await page.evaluate(n=>window.look.stages(n),short?2:24)
    function percentiles(rows){
      const a=rows.slice().sort((x,y)=>x-y)
      return [.5,.95,.99].map(q=>a[Math.ceil(q*a.length)-1])
    }
    data.summary={first:percentiles(data.keys.map(r=>r.total)),fit:percentiles(data.keys.map(r=>r.fit)),
      display:percentiles(data.draws)}
    await save(name+'/stages.json',data)
    console.log(name,'stages',data.summary)
  }
}
