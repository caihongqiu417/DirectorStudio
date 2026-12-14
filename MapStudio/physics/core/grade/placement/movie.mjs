import {deflateSync} from 'node:zlib'
import {readFile,writeFile,mkdtemp,open} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createTake} from '../../../index.mjs'
import {hash} from '../recheck/replay.mjs'
import {bake} from '../../studio/bake.mjs'
import {cameraFit,raster} from '../../screen/raster.mjs'
import {displayFrame} from './index.mjs'

const [input,dir,syncDir]=process.argv.slice(2)
const read=async f=>JSON.parse(await readFile(f,'utf8'))
const report=await read(join(dir,'report.json'))
assert.ok(report.verified)
const sync=syncDir&&await read(join(syncDir,'report.json'))
if(syncDir)assert.ok(sync.verified)
const out=await mkdtemp(join(syncDir||dir,'movie-'))
console.log(out)
const w=664,h=368,iw=324,ih=174
const file=await open(join(out,'panels.bin'),'wx')
const parts=[]
async function panel(rgba){
  const block=deflateSync(Buffer.from(rgba),{level:2})
  const size=Buffer.alloc(4)
  size.writeUInt32LE(block.length)
  await file.writeFile(Buffer.concat([size,block]))
}
try{
  for(const {index,base,selected,strength} of report.routes){
    const pair=[]
    const solved=[dir,'placement',strength||1,selected]
    const before=sync?solved:[input,'feedback','feedback',base]
    for(const [folder,suffix,trace,stats] of [before,solved]){
      const take=await read(join(folder,index+'-'+suffix+'.take.json'))
      const rows=await read(join(folder,index+'-'+trace+'.trace.json'))
      const display=sync&&pair.length===1
      const layer=display&&await read(join(syncDir,index+'-sync.json'))
      if(display){
        const probes=await read(join(syncDir,index+'-sync.trace.json'))
        for(const p of probes){
          const foot=rows[p.tick].feet.find(f=>f.side===p.side)
          foot.targetShin=p.after
          foot.kneeError=p.afterError
        }
      }
      const tl=createTake(take),digests=[]
      const cache=bake({length:tl.length,fps:tl.fps,dispose:tl.dispose,at(i){
        const f=displayFrame(tl.at(i),layer)
        digests.push(hash(f))
        return f
      }},()=>{},take)
      assert.equal(hash(digests),display?sync.routes.find(p=>p.index===index).summary.renderHash:stats.digest)
      assert.equal(cache.fps,24)
      assert.equal(cache.frames.length,rows.length)
      const boxId=take.systems.environment.probes.find(p=>p.body).body
      pair.push({cache,rows,boxId,meshes:take.systems.scene.scene.meshes})
    }
    const fit=cameraFit(pair.map(p=>p.cache)),draw=raster(fit,w,h,0)
    const side=base.targetShin.side
    for(let i=0;i<base.frames;i++){
      const original=pair[0].rows[i].feet.find(f=>f.side===side)
      const center=original.kneeTarget.map((v,k)=>(v+original.heelTarget[k])/2)
      const inset=raster({...fit,span:[.52,.42,.26],center},iw,ih,1)
      for(const p of pair){
        const f=p.cache.frames[i]
        await panel(draw(f,true,true,p.meshes))
        await panel(inset({actors:f.actors,bodies:f.bodies.filter(b=>b.id===p.boxId)},false,false))
      }
    }
    parts.push({index,strength,fit,side,pair:pair.map(p=>p.rows)})
    console.log(index,base.frames)
  }
}finally{await file.close()}
await writeFile(join(out,'movie.json'),JSON.stringify({w,h,iw,ih,parts,sync:!!sync}))
