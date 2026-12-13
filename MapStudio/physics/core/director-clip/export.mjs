import {createTake,scene} from '../../index.mjs'
import {readFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {resolve,join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const base=resolve(homedir(),'Documents/ZaojingReview/CinePhysics-1213')
const home=join(base,'core/director-clip')
await mkdir(home,{recursive:true})
const out=await mkdtemp(join(home,'release-'))
console.log(out)
const hash=data=>createHash('sha256').update(data).digest('hex')
const samples=await readFile(join(base,'grasp/baseline.json'))
const folder=resolve(import.meta.dirname,'../../../../Tools/Verification/PropRecast')

for(const [i,take] of JSON.parse(samples).entries()){
  const name=take.name+'·双人交接.directorpack'
  const pack=join(folder,name)
  const layout=JSON.parse(scene.sceneJSON(await scene.loadScene(pack)))
  const cue=layout.interactions.find(c=>c.kind==='handoff'&&c.body===take.rows[0].body.id)
  assert(cue)
  const {fps,duration}=layout
  assert.equal(take.fps,fps)
  assert.equal(take.rows.length,duration)
  const dwell=.08
  const frames=take.rows.map(({body,actors},tick)=>{
    const {id,position,rotation}=body
    assert.equal(id,cue.body)
    const posed=scene.sampleScene(layout,tick,undefined,[{id,position,rotation}])
    const {shapes}=scene.rigidInputs(posed).bodies.find(b=>b.id===id)
    if(tick>=cue.start&&tick<cue.end){
      for(const [who,intent] of [[cue.giver,'offer'],[cue.receiver,'receive']]){
        const h=actors.find(a=>a.id===who.actor).hands[who.hand.toLowerCase()]
        // Keep the target stable through approach. Changing grip IDs midway
        // creates a spurious abandoned attempt while the fingers are closing.
        Object.assign(h,{targetBody:id,targetGrip:who.anchor})
        if(who===cue.giver || tick>=cue.tick-Math.ceil(dwell*fps))h.intent=intent
      }
    }
    const geometry=layout.bodies.find(b=>b.id===id).geometry
    return {actors,bodies:[{id,position,rotation,shapes,shape:shapes[0],geometry}]}
  })
  const project={format:'cine/take@1',title:take.name+' · 双人交接',fps,interval:12,frames,
    systems:{scene:{scene:layout,liveIds:[cue.body]},grasp:{dwell}},
    metadata:{labels:Object.fromEntries([...layout.cast,...layout.bodies].map(b=>[b.id,b.name]))},
    source:{file:name,packSha256:hash(await readFile(pack)),samplesSha256:hash(samples),motion:'recorded'}}
  const file=join(out,i+'.take.json')
  await writeFile(file,JSON.stringify(project)+'\n',{flag:'wx'})
  const shot=createTake(JSON.parse(await readFile(file,'utf8')))
  try{
    const events=frames.flatMap((_,t)=>shot.at(t).events)
    console.log(file,events.map(e=>[e.tick,e.type,e.actorId,e.reason]))
    assert(events.some(e=>e.type==='grasp.transfer'&&e.actorId===cue.receiver.actor))
    assert(!events.some(e=>e.type==='grasp.miss'))
  }finally{shot.dispose()}
}
