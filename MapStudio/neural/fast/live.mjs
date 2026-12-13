import {readFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
export async function live({page,review,out,save,keep,stats,legacy}){
  await page.waitForFunction(()=>window.live)
  const device=await page.evaluate(()=>window.live.device)
  console.log(device)
  assert.doesNotMatch(device,/SwiftShader|Basic Render/)
  for(const [name,src] of [['arch','NeuralStream-1213/ui4/arch.zaojing'],['garden','pattern-ui03/garden.zaojing']]){
    const file=(await readFile(join(review,src))).toString('base64')
    const {saved,snapshots,edit}=await page.evaluate(args=>window.live.setup(...args),[file,name==='arch'])
    const timings={}
    for(const [key,row] of Object.entries(snapshots)){
      await keep(name+'-'+key+'-source.png',row.src)
      await keep(name+'-'+key+'-output.png',row.dst)
      timings[key]=row.timing
    }
    if(saved){
      await keep('reopened.zaojing',saved)
      const {candidate,restored,swap,reopened}=snapshots
      for (const key of ['src','dst']){
        assert(candidate[key]!==swap[key])
        assert(candidate[key]===restored[key]&&restored[key]===reopened[key])
      }
    }
    await save(name+'-edit.json',{src,device,edit,timings})
    const start=Date.now()
    const rows=await page.evaluate(()=>window.live.play())
    const end=Date.now()
    const summary=stats(rows)
    console.log(name,summary)
    await save(name+'.json',{start,end,device,rows,stats:summary})
    const playStart=Date.now()
    const played=await page.evaluate(()=>window.live.play(false,true))
    const missed=played.filter(r=>r.end>r.due+1000/24).map(r=>r.i)
    await save(name+'-24.json',{start:playStart,end:Date.now(),device,rows:played,stats:stats(played),missed})
    console.log('24 fps deadlines missed',missed)
    if(legacy)continue
    const captured=await page.evaluate(()=>window.live.play(true))
    await save(name+'-record.json',{device,rows:captured,stats:stats(captured)})
    await mkdir(join(out,name))
    for(let i=0;i<captured.length;i++){
      const {jpeg,output}=await page.evaluate(i=>window.live.frame(i),i)
      await keep(name+'/'+i+'.jpg',jpeg)
      await keep(name+'/'+i+'.png',output)
    }
  }
}
