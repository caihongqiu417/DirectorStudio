import {readFile,writeFile,open,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createTake} from '../../../../index.mjs'
import {cameraFit,raster} from '../../../screen/raster.mjs'
import {bake} from '../../../studio/bake.mjs'
import {hash} from '../replay.mjs'
import {displayFrame} from './index.mjs'

const [source,dir]=process.argv.slice(2)
const load=async p=>JSON.parse(await readFile(p,'utf8'))
const input=await load(source),report=await load(join(dir,'report.json')),layer=await load(join(dir,'preview.json'))
const digest=hash(input)
assert.ok(report.verified&&digest===report.input&&hash(layer)===report.layer&&input.fps===24)
const out=await mkdtemp(join(dir,'movie-'))
console.log(out)
const shots=[]
for(const [overlay,expected] of [[null,report.solved],[layer,report.visual]]){
  const timeline=createTake(input),frames=[]
  const cache=bake({length:timeline.length,fps:timeline.fps,dispose:timeline.dispose,at(i){
    const frame=displayFrame(timeline.at(i),overlay,digest)
    frames.push(hash(frame))
    return frame
  }},()=>{},input)
  assert.equal(hash(frames),expected)
  shots.push(cache)
}
const fit=cameraFit(shots),width=742,height=404,detail=[362,192]
const scene=raster(fit,width,height,0)
const boxId=input.systems.environment.probes.find(p=>p.body).body
const frames=shots[0].frames.length,meshes=input.systems.scene.scene.meshes
const stream=await open(join(out,'pair.rgba'),'wx')
try{
  for(let i=0;i<frames;i++){
    const a=shots[0].frames[i].actors.find(a=>a.id===layer.id)
    const ctr=a.joints[report.probe.side+'Foot'].slice()
    ctr[1]+=.09
    const opposite=raster({...fit,center:ctr,span:[.46,.22,.29]},...detail,1)
    for(const cache of shots){
      const frame=cache.frames[i]
      await stream.writeFile(Buffer.from(scene(frame,true,true,meshes)))
      const cropped={actors:frame.actors,bodies:frame.bodies.filter(b=>b.id===boxId)}
      await stream.writeFile(Buffer.from(opposite(cropped,false,false)))
    }
  }
}finally{await stream.close()}
await writeFile(join(out,'camera.json'),JSON.stringify({digest,fit,width,height,detail,frames,fps:24,
  side:report.probe.side,focus:report.probe.tick}))
