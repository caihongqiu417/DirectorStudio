import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
import {mkdtemp,open,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {audit} from '../drive/audit.mjs'
import {optionsFor} from './index.mjs'
import {hash} from '../recheck/replay.mjs'
import {cameraFit,raster} from '../../screen/raster.mjs'
import {forViewport,bake} from '../../studio/bake.mjs'

const [dir]=process.argv.slice(2)
const read=async name=>JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))
const modes=['original','guard','distance','clearance']
const out=await mkdtemp(join(dir,'movie-'))
console.log(out)
const w=410,h=316,ih=196,parts=[]
const crate=optionsFor(await read('original.take'))[0].boxId
for(const key of modes){
  const take=await read(key+'.take')
  const {rows,result}=modes.indexOf(key)<2?audit(take,{reverse:false}):{
    rows:await read(key+'.trace'),result:(await read(key+'.verified')).result}
  const tl=createTake(forViewport(take)),frames=[]
  const cache=bake({length:tl.length,fps:tl.fps,dispose:tl.dispose,at(t){
    const f=tl.at(t)
    frames.push(hash(f))
    return f
  }},()=>{},take)
  assert.equal(hash(frames),result.digest)
  assert.equal(rows.length,cache.frames.length)
  assert.equal(cache.fps,24)
  parts.push({cache,rows,crate,meshes:take.systems.scene.scene.meshes,title:key})
}
const fit=cameraFit(parts.map(p=>p.cache))
const full=raster(fit,w,h,3,.76)
const stream=await open(join(out,'panels.bin'),'wx')
async function write(pixels){
  const bytes=deflateSync(Buffer.from(pixels),{level:2})
  const prefix=Buffer.alloc(4)
  prefix.writeUInt32LE(bytes.length)
  await stream.writeFile(Buffer.concat([prefix,bytes]))
}
try{
  for(let t=0;t<parts[0].rows.length;t++){
    const heels=parts.flatMap(p=>p.rows[t].feet.map(f=>f.heelTarget))
    const center=[0,1,2].map(i=>heels.reduce((s,p)=>s+p[i],0)/heels.length)
    center[1]+=.19
    const detail=raster({...fit,center,span:[1.20,.67,1.6]},w,ih,3,Math.PI+.22)
    for(const {cache,crate,meshes} of parts){
      const f=cache.frames[t]
      await write(full(f,true,true,meshes))
      // Isolate the foot/box pair in the reverse close-up, after the full solve.
      await write(detail({...f,cloth:[],bodies:f.bodies.filter(b=>b.id===crate)},true,true,meshes))
    }
  }
}finally{await stream.close()}
await writeFile(join(out,'movie.json'),JSON.stringify({w,h,ih,fit,parts:parts.map(({rows,title})=>({rows,title}))}))
