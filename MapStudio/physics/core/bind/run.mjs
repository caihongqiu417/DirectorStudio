// Fixed input fixtures only. No edits to the source scene, mesh or motion.
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {scene,actors,createTake,createSession} from '../../index.mjs'
import {bindTake} from './index.mjs'

const base=process.env.ZAOJING_REVIEW??join(homedir(),'Documents/ZaojingReview')
const root=join(base,'CinePhysics-1213/core/bind')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'run-'))
console.log(out)
const write=(name,value)=>writeFile(join(out,name),JSON.stringify(value))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const hash=obj=>sha(JSON.stringify(obj))
const saved=join(base,'dock-shift01/dressed.zaojing')
const source=sha(await readFile(saved))
const file=new URL('../../../../Assets/StreamingAssets/Locomotion/82_08.bvh',import.meta.url)
const bvh=await readFile(file)
const fps=24,first=1080,last=1315
const clip=actors.readBVH(bvh.toString(),fps,undefined,{startFrame:first,endFrame:last,hz:120})
const original=hash(clip)
const project=await scene.loadScene(saved,{exchangePath:join(base,'engines/dock-v2/exchange'),fps})
const initial=scene.sampleScene(project)
const initialDigest=hash(initial)
const prop='prop_8e2505afb1b7431b',bed='@terrain',water='@water'
const x=2.1,z=-46.57
const hit=id=>scene.surfaceQuery(project,initial.bodies.find(b=>b.id===id),{point:[x,30,z],direction:[0,-1,0]})
const ground=hit(bed),surface=hit(water)
const floor=ground.point[1],depth=surface.point[1]-floor
assert.ok(depth>.02&&depth<.1)
// The engineering test uses a local flat proxy at measured depth. Do not
// infer a walkable floor from a water plane or assume the whole coast is flat.
const layer=scene.makeLayer(project,[{id:bed,proxies:[{kind:'box',local:[x,floor-.05,z],size:[4,.1,4]}]}])
const actor={id:'lead',...clip,rig:{heel:.045,toe:.02},footLoad:300}
const track=(dx,dy,dz)=>({...actor,offset:[dx,dy,dz]})
const bounds=[x-2,z-2,x+2,z+2]
const dock=shift=>bindTake({scene:project,layer,tracks:[track(x+1.18,floor,z+shift)],floor,
  bindings:[{id:prop,mode:'dynamic',position:[x,.47,z+1],mass:9.8},{id:water,surface:{bounds,cell:.06,depth}}]})
const blankFile='empty.director'
await write(blankFile,{fps,duration:clip.samples.length,props:[],actors:[],title:'空工程'})
const blank=await scene.loadScene(join(out,blankFile))
const test=bindTake({scene:blank,tracks:[track(1.18,0,0)],floor:0,surfaces:[
  {id:'grass',kind:'grass',bounds:[-2,-2,2,2],cell:.05},{id:'soil',kind:'soil',bounds:[-2,-2,2,2],cell:.05}
]})
const report={project:source,scene:project.revision,motion:sha(bvh),clip:{first,last,hz:clip.hz,fps,
  length:clip.samples.length,stride:clip.stride},ground,surface,depth,results:{}}

async function replay(name,{take,diagnostics}){
  const json=JSON.stringify(take)
  assert.ok(!json.includes('HOST_PRIVATE')&&!json.includes('Documents')&&!json.includes('primitives'))
  await write(name+'.take.json',take)
  const copy=JSON.parse(await readFile(join(out,name+'.take.json'),'utf8'))
  assert.deepEqual(copy,take)
  const timeline=createTake(copy)
  const digests=[],rows=[],peaks={},events=[]
  try{
    for(let tick=0;tick<timeline.length;tick++){
      const f=timeline.at(tick),item=f.bodies.find(b=>b.id===prop)
      assert.ok(Object.values(f.actors[0].joints).every(p=>p.every(Number.isFinite)))
      if(item){
        assert.equal(item.geometry,initial.bodies.find(b=>b.id===prop).geometry)
        assert.equal(item.mass,9.8)
      }
      const e=f.channels.environment
      for(const s of e.surfaces)peaks[s.kind]=Math.max(peaks[s.kind]??0,s.peak)
      events.push(...f.events.filter(e=>e.type.startsWith('environment.')).map(e=>[tick,e.type,e.joint??e.body]))
      rows.push({tick,sourceFrame:clip.mapping[tick].sourceFrame,joints:f.actors[0].joints,
        soleGaps:f.channels.actors[0].soleGaps,body:item?.proxies[0],environment:e})
      digests.push(hash(f))
    }
    const scrubs=[21,0,37,7,timeline.length-1]
    for(const tick of scrubs)assert.equal(hash(timeline.at(tick)),digests[tick])
    await write(name+'.frames.json',rows)
    const contacts=take.systems.actors.tracks.lead.contacts.map(c=>[c.kind,c.side,c.start,c.end])
    report.results[name]={digest:hash(digests),bytes:Buffer.byteLength(json),proxies:take.systems.rigid.proxies.length,
      probes:take.systems.environment.probes.length,actors:take.frames[0].actors.length,
      bodies:take.systems.scene.scene.bodies.length,contacts,peaks,events,scrubs,diagnostics}
  }finally{timeline.dispose()}
}
await replay('empty',test)
const firstTake=dock(0),next=dock(-3)
const session=createSession(firstTake.take)
const move=session.propose(next.take)
await replay('dock',{...firstTake,take:session.project})
await replay('moved',{...next,take:move.project})
assert.deepEqual(session.project,firstTake.take)
session.approve(move.id)
session.approve(session.undo().id)
await replay('undo',{...firstTake,take:session.project})
const {empty,dock:real,moved,undo}=report.results
assert.ok(empty.peaks.grass>0&&empty.peaks.soil>0)
assert.equal(real.contacts.length,3)
assert.deepEqual(real.contacts,moved.contacts)
assert.deepEqual(real.contacts,empty.contacts)
assert.ok(real.events.some(e=>e[2]==='RightFoot')&&real.events.some(e=>e[2]==='LeftFoot'))
assert.ok(real.events.some(e=>e[2]===prop))
assert.ok(!moved.events.some(e=>e[2]!==prop)&&moved.events.some(e=>e[2]===prop))
assert.equal(real.digest,undo.digest)
assert.equal(source,sha(await readFile(saved)))
assert.equal(initialDigest,hash(scene.sampleScene(project)))
assert.equal(original,hash(clip))
await write('report.json',report)
console.log({depth,contacts:real.contacts,events:real.events,afterMove:moved.events,peaks:empty.peaks,
  dock:real.peaks,undo:real.digest===undo.digest,diagnostics:real.diagnostics})
