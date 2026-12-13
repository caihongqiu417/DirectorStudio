// Exercise the workbench's own cache, cue lanes and CPU viewport.
import {createTake} from '../../../index.mjs'
import {bake,forViewport,lanes} from '../../studio/bake.mjs'
import {cameraFit,raster} from '../../screen/raster.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {crc32,deflateSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {hash} from './measure.mjs'

const root=process.argv[2]
if(!root)throw Error('请指定 run.mjs 的输出目录')
const width=800,height=520
function png(pixels){
  assert.equal(pixels.length,width*height*4)
  const int=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
  const chunk=(k,data)=>{
    const raw=Buffer.concat([Buffer.from(k),data])
    return Buffer.concat([int(data.length),raw,int(crc32(raw))])
  }
  const scan=Buffer.alloc((width*4+1)*height)
  for(let i=0;i<height;i++)scan.set(pixels.subarray(i*width*4,(i+1)*width*4),i*(width*4+1)+1)
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
    chunk('IHDR',Buffer.concat([int(width),int(height),Buffer.from([8,6,0,0,0])])),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))])
}
const inputs=[],caches=[]
for(const name of ['original','moved']){
  const p=forViewport(JSON.parse(await readFile(join(root,'dock.'+name+'.take.json'),'utf8')))
  const cached=bake(createTake(p),()=>{},p)
  const terrain=p.metadata.grade.bedId
  assert.ok(cached.frames.every(f=>f.meshPoses.some(m=>m.id===terrain)&&f.actors.length&&
    f.fields[0].height.length===f.fields[0].nx*f.fields[0].nz&&f.cloth[0].vertices.length))
  inputs.push({name,p})
  caches.push(cached)
}
const fit=cameraFit(caches),report={fit,versions:{}}
for(const [i,{name,p}] of inputs.entries()){
  const {frames,ms,diagnostics}=caches[i]
  const flags=lanes.map(([k],i)=>[k,frames.filter(r=>r.flags[i]).length])
  const poses=[]
  for(const view of [0,1]){
    const draw=raster(fit,width,height,view)
    const tick=view?112:25
    const data=png(draw(frames[tick],true,true,p.systems.scene.scene.meshes))
    const file=name+'-'+tick+'.png'
    await writeFile(join(root,file),data)
    poses.push({tick,file,view})
  }
  const v={length:frames.length,ms,diagnostics,flags,poses,rig:hash(p.systems.rigid)}
  report.versions[name]=v
  console.log(name,JSON.stringify(v))
}
assert.equal(report.versions.original.rig,report.versions.moved.rig)
await writeFile(join(root,'studio.json'),JSON.stringify(report))
