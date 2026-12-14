import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
import {mkdtemp,open,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {hash} from '../recheck/replay.mjs'
import {cameraFit,raster} from '../../screen/raster.mjs'
import {bake} from '../../studio/bake.mjs'
import {mix} from '../../../actors/math.mjs'

const [input,dir]=process.argv.slice(2)
const read=async path=>JSON.parse(await readFile(path,'utf8'))
const report=await read(join(dir,'report.json'))
assert.ok(report.verified)
const out=await mkdtemp(join(dir,'movie-'))
console.log(out)
const w=664,h=368,iw=324,ih=174,parts=[]
const stream=await open(join(out,'panels.bin'),'wx')
async function write(pixels){
  const bytes=deflateSync(Buffer.from(pixels),{level:2})
  const prefix=Buffer.alloc(4)
  prefix.writeUInt32LE(bytes.length)
  await stream.writeFile(Buffer.concat([prefix,bytes]))
}
try{
  for(const {index,name,before,after,sourceHash,proposed} of report.routes){
    const pair=[]
    for(const [takeFile,trace,expected] of [[join(input,name+'.take.json'),'before',before],[join(dir,index+'-step.take.json'),'step',after]]){
      const take=await read(takeFile),rows=await read(join(dir,index+'-'+trace+'.trace.json'))
      if(trace==='before')assert.equal(sourceHash,hash(take))
      const tl=createTake(take),frames=[]
      const cache=bake({length:tl.length,fps:tl.fps,dispose:tl.dispose,at(t){
        const f=tl.at(t)
        frames.push(hash(f))
        return f
      }},()=>{},take)
      assert.equal(hash(frames),expected.digest)
      assert.equal(cache.fps,24)
      const box=take.systems.environment.probes.find(p=>p.body).body
      pair.push({cache,rows,box,meshes:take.systems.scene.scene.meshes})
    }
    const fit=cameraFit(pair.map(t=>t.cache)),full=raster(fit,w,h,0)
    for(let i=0;i<before.frames;i++){
      const [a,b]=pair[0].rows[i].feet
      const weight=p=>1/(1+Math.max(0,p.targetSole)/75)**2
      const center=mix(a.heelTarget,b.heelTarget,weight(b)/(weight(a)+weight(b)))
      center[1]+=.095
      const detail=raster({...fit,center,span:[.56,.33,.34]},iw,ih,1)
      for(const {cache,meshes,box} of pair){
        const f=cache.frames[i]
        await write(full(f,true,true,meshes))
        await write(detail({actors:f.actors,bodies:f.bodies.filter(p=>p.id===box)},false,false))
      }
    }
    parts.push({index,proposed,fit,pair:pair.map(t=>t.rows)})
    console.log(index,before.frames)
  }
}finally{await stream.close()}
await writeFile(join(out,'movie.json'),JSON.stringify({w,h,iw,ih,parts}))
