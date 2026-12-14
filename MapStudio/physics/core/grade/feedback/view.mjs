import assert from 'node:assert/strict'
import {readFile,writeFile,open,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {hash} from '../recheck/replay.mjs'
import {bake} from '../../studio/bake.mjs'
import {cameraFit,raster} from '../../screen/raster.mjs'

const [src,dir,key='1']=process.argv.slice(2)
const read=async file=>JSON.parse(await readFile(file,'utf8'))
const report=await read(join(dir,'report.json'))
assert.ok(report.verified)
const route=report.routes.find(v=>v.index===+key)
const out=await mkdtemp(join(dir,'view-'))
console.log(out)
const pair=[]
for(const [folder,label,expected] of [[src,'finer',route.before],[dir,'feedback',route.after]]){
  const base=join(folder,key+'-'+label)
  const take=await read(base+'.take.json'),rows=await read(base+'.trace.json')
  const timeline=createTake(take),digests=[]
  const cache=bake({fps:timeline.fps,length:timeline.length,dispose:timeline.dispose,at(i){
    const f=timeline.at(i)
    digests.push(hash(f))
    return f
  }},()=>{},take)
  assert.equal(hash(digests),expected.digest)
  assert.equal(cache.fps,24)
  const box=take.systems.environment.probes.find(p=>p.body).body
  pair.push({cache,rows,box,meshes:take.systems.scene.scene.meshes})
}
const w=664,h=368,iw=324,ih=174
const fit=cameraFit(pair.map(p=>p.cache)),draw=raster(fit,w,h,0)
const side=route.before.targetShin.side
const raw=await open(join(out,'panels.rgba'),'wx')
try{
  for(let i=0;i<pair[0].rows.length;i++){
    const row=pair[0].rows[i].feet.find(f=>f.side===side)
    const center=row.kneeTarget.map((v,k)=>(v+row.heelTarget[k])/2)
    const close=raster({...fit,center,span:[.52,.42,.26]},iw,ih,1)
    for(const p of pair){
      const f=p.cache.frames[i]
      await raw.writeFile(Buffer.from(draw(f,true,true,p.meshes)))
      const focus=close({actors:f.actors,bodies:f.bodies.filter(b=>b.id===p.box)},false,false)
      await raw.writeFile(Buffer.from(focus))
    }
  }
}finally{await raw.close()}
const data={fit,w,h,iw,ih,side,focus:route.before.targetShin.tick,pair:pair.map(p=>p.rows)}
await writeFile(join(out,'view.json'),JSON.stringify(data))
