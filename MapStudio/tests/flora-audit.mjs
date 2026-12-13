/** Compare actual user projects, holding the camera, lighting and clock fixed.
 * Only the planted layers are switched off for the isolated comparison. */
import {base,start,reports} from './driver.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {unzipSync,zipSync,strToU8,strFromU8} from 'fflate'
import {compile,Session} from '../dist/sdk/index.js'
import assert from 'node:assert/strict'
const {page,errors,browser}=await start(1920,1080)
const report=[]
const parse=bytes=>JSON.parse(strFromU8(bytes))
async function scan(folder,prefix,plainFolder){
  const source=await readFile(join(reports,folder,'reopened.zaojing'))
  const files=unzipSync(source)
  const session=new Session(parse(files['world.json']))
  const all=compile(session.world)
  const groups=all.world.nodes.filter(n=>n.body.grove)
  const ids=all.objects.filter(n=>n.sample!==undefined&&groups.some(g=>n.sourceId===g.id)).map(n=>n.id)
  const before=session.propose(groups.map(n=>({op:'replace',node:{...n,visible:false}})))
  const background=compile(before.world)
  assert.deepEqual(all.objects.filter(n=>!ids.includes(n.id)),background.objects)
  assert.deepEqual(all.obstacles,background.obstacles)
  const bare=await readFile(join(reports,plainFolder,'plain.zaojing'))
  const cameras=all.world.cameras.slice(-4)
  assert.equal(cameras.length,4)
  for(const [tag,data] of [['plain',bare],['before',zipSync({...files,'world.json':strToU8(JSON.stringify(before.world))})],['after',source]]){
    await page.evaluate(raw=>window.sequence.load(raw),Buffer.from(data).toString('base64'))
    for(const [index,{view:stored,name}] of cameras.entries()){
      // The preview is rendered at 16:9. Stored cameras may come from a narrower
      // workbench with an open drawer. Pick on the exact active canvas.
      const view={...stored,aspect:1920/1080}
      const key=prefix+'-'+index+'-'+tag
      const {jpeg,...out}=await page.evaluate(({view,ids})=>{
        const v=window.sequence.viewport
        const selected=new Set(ids)
        const stats=[]
        for(const time of ids.length?[1.25,4]:[4]){
          v.renderAt(view,time,'beauty')
          if(!ids.length)continue
          const f=v.measure(),pixels=[],seen=new Set()
          const id=i=>f.keys[f.id[4*i]|(f.id[4*i+1]<<8)|(f.id[4*i+2]<<16)]
          for(let i=0;i<f.width*f.height;i++){
            const k=id(i)
            if(!selected.has(k))continue
            seen.add(k)
            if([1,-1,f.width,-f.width].every(d=>k===id(i+d)))pixels.push(i)
          }
          const tests=Math.min(pixels.length,12)
          const misses=[]
          let matched=0
          for(let j=0;j<tests;j++){
            const i=pixels[Math.floor((j+.5)*pixels.length/tests)]
            const hit=v.pick([(i%f.width+.5)/f.width,(Math.floor(i/f.width)+.5)/f.height],false)
            if(hit?.id===id(i))matched++
            else misses.push({x:i%f.width,y:Math.floor(i/f.width),hit:hit?.id,wanted:id(i)})
          }
          stats.push({time,visible:seen.size,tests,matched,misses})
        }
        return {stats,jpeg:v.canvas.toDataURL('image/jpeg',.97).split(',')[1]}
      },{view,ids:tag==='after'?ids:[]})
      await writeFile(join(reports,key+'.jpg'),Buffer.from(jpeg,'base64'))
      report.push({key,name,view,plants:ids.length,...out})
      if(out.stats.length)console.log(key,JSON.stringify(out.stats.map(({time,matched,tests})=>({time,matched,tests}))))
    }
  }
  session.discard(before.id)
}
try{
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  await scan(process.argv[2]||'flora-spring1','spring',process.argv[3]||'flora-start1')
  await scan(process.argv[4]||'flora-ridge1','fall',process.argv[5]||'flora-autumn1')
  const checks=report.flatMap(v=>v.stats)
  const stats={tests:checks.reduce((a,b)=>a+b.tests,0),matched:checks.reduce((a,b)=>a+b.matched,0)}
  await writeFile(join(reports,'flora-audit.json'),JSON.stringify({stats,report},null,2))
  console.log(stats)
  assert.ok(stats.tests>100&&stats.matched>=.98*stats.tests)
  assert.deepEqual(errors,[])
}finally{await browser.close()}
