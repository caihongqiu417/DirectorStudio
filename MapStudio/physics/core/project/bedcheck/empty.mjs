// Deliberately remove every actor from the rigid world. Recheck the matched
// control from a full run, where only one actor/crate pair was filtered.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {readFile,mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {gzipSync,gunzipSync} from 'node:zlib'
import {createTake} from '../../../index.mjs'
import {build} from '../../../rigid/world.mjs'
import {bedBackend} from '../../grade/bedmesh/index.mjs'

const R=createRequire(import.meta.url)('@dimforge/rapier3d-compat')
assert.equal(R.version(),'0.21.0')
const [file,review,out]=process.argv.slice(2)
const bytes=await readFile(file),take=JSON.parse(bytes)
const control=JSON.parse(gunzipSync(await readFile(join(review,'control.json.gz'))))
const source=createHash('sha256').update(bytes).digest('hex')
assert.equal(control.source,source)
const {crate}=take.metadata.port.extras,{hz,proxies,bodies}=take.systems.rigid
const per=hz/take.fps
assert(proxies.length>0&&Number.isInteger(per))
const path=[]
function rigid(config){
  assert.deepEqual(config.proxies,proxies)
  const options={...config,proxies:[]}
  const n=options.bodies.findIndex(b=>b.id===crate)
  assert(n>=0)
  const instances=[]
  class Empty extends R.World{
    createRigidBody(...args){
      const body=super.createRigidBody(...args)
      instances.push(body)
      return body
    }
    step(...args){
      assert.equal(instances.length,bodies.length)
      super.step(...args)
      const {x,y,z}=instances[n].collider(0).translation()
      path.push([x,y,z])
    }
  }
  const api={...R,World:Empty}
  if(!options.bodies.some(b=>b.shapes?.some(s=>s.type==='bedmesh')))return build(api,options)
  const bed=bedBackend(api,options)
  return build(bed.api,bed.config)
}
const scene=createTake(take,{rigid})
try{
  for(let t=0;t<scene.length;t++){
    const state=scene.at(t)
    assert(!state.channels.rigid.proxies?.length)
  }
}finally{scene.dispose()}
assert.equal(path.length,take.frames.length*per)
const rows=path.slice(per-1)
assert.equal(rows.length,control.free.length)
const first=control.contact.findIndex(r=>Object.keys(r.forces).length)
assert(first>0)
const shift=(a,b)=>1000*Math.hypot(a[0]-b[0],a[2]-b[2])
const offsets=rows.map(p=>shift(p,rows[0]))
const before=rows[first-1]
const stats={source,removed:proxies.length,frames:take.frames.length,hz,fps:take.fps,
  peakXZMM:Math.max(...offsets),peakFrame:offsets.indexOf(Math.max(...offsets))/per,
  endXZMM:offsets.at(-1),firstActorForceAt:first/per,beforeForceXZMM:offsets[first-1],
  afterXZMM:shift(rows.at(-1),before),afterPeakXZMM:Math.max(...rows.slice(first).map(p=>shift(p,before))),
  controlDifferenceMM:Math.max(...rows.map((p,i)=>1000*Math.hypot(...p.map((x,k)=>x-control.free[i].box[k]))))}
const dir=await mkdtemp(join(out,'empty-'))
await writeFile(join(dir,'path.json.gz'),gzipSync(JSON.stringify({source,path})),{flag:'wx'})
await writeFile(join(dir,'empty.json'),JSON.stringify(stats),{flag:'wx'})
console.log(dir,JSON.stringify(stats))
