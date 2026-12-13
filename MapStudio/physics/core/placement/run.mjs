import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {createTake,createSession} from '../../index.mjs'
import {reblock} from './index.mjs'

const base=join(process.env.ZAOJING_REVIEW??join(homedir(),'Documents/ZaojingReview'),'CinePhysics-1213/core')
const root=join(base,'placement')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'run-'))
console.log(out)
const load=async file=>JSON.parse(await readFile(file,'utf8'))
const save=(file,v)=>writeFile(join(out,file),JSON.stringify(v))
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const reports={}
async function trial(name,source){
  const file=name+'.take.json'
  await save(file,source)
  const take=await load(join(out,file))
  assert.equal(hash(take),hash(source))
  const timeline=createTake(take),digests=[],hands=[],hits=[],water=[]
  const start=performance.now()
  let peak=0,seat=0,palm=0,final,field
  try{
    for(let tick=0;tick<timeline.length;tick++){
      const f=timeline.at(tick)
      digests.push(hash(f))
      for(const e of f.events){
        if(e.type.startsWith('grasp.'))hands.push([tick,e.type,e.actorId,e.side])
        if(e.type==='environment.water.enter')water.push([tick,e.joint??e.body])
      }
      const s=f.channels.environment?.surfaces.find(s=>s.kind==='water')
      if(s){
        assert.equal(s.height.length,s.nx*s.nz)
        peak=Math.max(peak,s.peak)
        field=[s.nx,s.nz]
        const id=take.dynamicIds[0],obj=f.bodies.find(b=>b.id===id)
        final=obj.proxies[0].position
        const actorIds=new Set(f.channels.rigid.proxies.map(p=>p.id))
        const c=f.channels.rigid.contacts.find(c=>[c.a,c.b].includes(id)&&[c.a,c.b].some(x=>actorIds.has(x)))
        if(c)hits.push([tick,c.a===id?c.b:c.a])
      }
      for(const a of f.channels.actors??[])for(const c of a.contacts){
        if(c.touching&&c.kind==='hand')palm++
        if(c.touching&&c.kind==='seat')seat++
      }
    }
    const last=timeline.length-1,checks=[Math.floor(last*.47),0,last]
    for(const tick of checks)assert.equal(hash(timeline.at(tick)),digests[tick])
    reports[name]={frames:timeline.length,fps:take.fps,checks,project:hash(take),digest:hash(digests),
      ms:Math.round(performance.now()-start),hits,water,peak,field,final,hands,seat,palm}
    await save(name+'.report.json',reports[name])
    console.log(name,{water,peak,first:hits[0],count:hits.length,final,hands,seat,palm})
    return reports[name]
  }finally{timeline.dispose()}
}

const sources=[
  ['dock','bind/run-NPx4Fh/dock.take.json',{offset:[0,0,.75]}],
  ['handoff','director-clip/0.take.json',{offset:[1,0,0],yaw:Math.PI}],
  ['bench','bench02/original.take.json',{offset:[1,0,0]}]
]
for(const [key,path,edit] of sources){
  const original=await load(join(base,path))
  if(key==='dock')original.systems.environment.fields=true
  const id=key==='handoff'?original.systems.scene.scene.interactions.find(x=>x.kind==='handoff').receiver.actor:
    original.frames[0].actors[0].id
  const session=createSession(original)
  const {project,diagnostics}=reblock(session.project,{id,...edit})
  const move=session.propose(project)
  const unchanged=()=>assert.equal(hash(original),hash(session.project))
  unchanged()
  assert.deepEqual(original.bodies,project.bodies)
  for(const [i,f] of original.frames.entries())assert.deepEqual(f.bodies,project.frames[i].bodies)
  const a=await trial(key+'-original',original)
  const b=await trial(key+'-target',move.project)
  assert.notEqual(a.digest,b.digest)
  b.diagnostics=diagnostics
  unchanged()
  session.approve(move.id)
  const undo=session.undo()
  const c=await trial(key+'-undo',undo.project)
  assert.equal(c.digest,a.digest)
  session.approve(undo.id)
  unchanged()
  assert.equal(hash(session.redo().project),hash(project))
  if(key==='dock'){
    const far=await trial('dock-far',reblock(original,{id,offset:[0,0,-3]}).project)
    assert.equal(a.hits.length,0)
    assert.equal(b.hits[0][0],8)
    assert.ok(b.final[0]-a.final[0]>.5)
    assert.equal(far.hits.length,0)
    assert.deepEqual(far.water,[[7,original.dynamicIds[0]]])
  }
  if(key==='handoff'){
    assert.ok(a.hands.some(([t,k])=>t===24&&k==='grasp.transfer'))
    assert.ok(!b.hands.some(([,k])=>k==='grasp.transfer'))
    assert.ok(b.hands.some(([,k])=>k==='grasp.miss'))
  }
  if(key==='bench'){
    assert.ok(a.palm&&a.seat)
    assert.ok(!b.palm&&!b.seat)
  }
  const reread=await load(join(base,path))
  if(key==='dock')reread.systems.environment.fields=true
  assert.equal(hash(reread),hash(original))
  await save('report.json',reports)
}
