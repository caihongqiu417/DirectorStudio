import {join} from 'node:path'
import {homedir} from 'node:os'
import {open,readFile,mkdtemp} from 'node:fs/promises'
import {raster} from '../../screen/raster.mjs'
import assert from 'node:assert/strict'
const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const [trial,origin=join(root,'intervals-DWUOFM')]=process.argv.slice(2)
assert(/^trial-[\w-]+$/.test(trial))
const source=join(root,'landing',trial)
const dest=await mkdtemp(join(source,'views-'))
console.log(dest)
const read=async p=>JSON.parse(await readFile(p,'utf8'))
const list=await read(join(origin,'report.json'))
const output=await open(join(dest,'angles.rgba'),'wx')
try{
  for(const {i,choice} of list){
    if(i===undefined)continue
    const take=await read(join(origin,i+'.original.take.json'))
    const meshes=take.systems.scene.scene.meshes
    const actors=take.native.samples[choice].frames
    const panels=await Promise.all(['box','exact480'].map(mode=>read(join(source,i+'-'+mode+'.json'))))
    for(let t=0;t<actors.length;t++){
      const frames=panels.map(p=>p.frames[t])
      const center=frames[0].position.map((a,k)=>(a+frames[1].position[k])/2)
      center[1]=Math.max(.076,center[1])
      for(let view=0;view<2;view++){
        const draw=raster({center,span:[.32,.208,.16],floorY:0,close:true},584,336,view)
        for(const pose of frames){
          const pixels=draw({actors:actors[t].actors,meshPoses:[pose]},false,false,meshes)
          await output.writeFile(Buffer.from(pixels))
        }
      }
    }
  }
}finally{await output.close()}
