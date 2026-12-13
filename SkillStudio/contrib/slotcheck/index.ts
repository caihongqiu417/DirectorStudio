import assert from 'node:assert/strict'
import {graphOf} from '../../sdk/board.js'
import {modify, projectSchema, Session, type Project} from '../../sdk/document.js'
import {bindSlot, composeSlots,unbindSlot} from '../../sdk/loadout.js'
import type {Runtime} from '../../sdk/runtime.js'
import {warrior,assassin,makeProject,place,play,type Repertoire} from './fixtures.js'

type Role='basic'|'skill'|'ultimate'
type Evidence=Record<string,unknown>
const roles:Role[]=['basic','skill','ultimate']
const clone=<T>(v:T):T=>structuredClone(v)
function add(p:Project,entry:string,role:Role,name:string){
  const before=clone(p)
  const next=bindSlot(p,entry,role,name)
  assert.deepEqual(p,before)
  const fresh=next.slots!.filter(x=>!p.slots?.some(old=>old.id===x.id))
  assert.equal(fresh.length,1)
  assert.deepEqual({...fresh[0],id:''},{id:'',role,name,entry})
  assert.deepEqual(next.skills,p.skills)
  return {project:next,slot:fresh[0]}
}
function copyStart(p:Project,ids:string[]){
  const before=clone(p)
  const next=composeSlots(p,ids)
  assert.deepEqual(p,before,'组合改变了输入')
  assert.deepEqual(next.skills.slice(0,p.skills.length),p.skills)
  assert.deepEqual(next.slots,p.slots)
  assert.equal(new Set(next.skills.map(s=>s.id)).size,next.skills.length)
  const oldEdges=graphOf(p).edges
  const originalIDs=new Set(p.skills.map(s=>s.id))
  assert.deepEqual(graphOf(next).edges.filter(e=>originalIDs.has(e.from)||originalIDs.has(e.to)),oldEdges)
  return {next,entry:next.skills[p.skills.length].id}
}

function activeSlot(p:Project,id:string){return p.slots!.find(s=>s.id===id)!}
type Playback=ReturnType<typeof play>
const kinds=(seq:Playback)=>seq.casts.map(c=>c.behavior?.kind??c.skill.pattern)
function sampleAt(seq:Playback,time:number){
  const f=seq.sample(time)
  return {contacts:f.contacts,statuses:f.statuses,motion:f.motion,actor:f.actor?.skill.id,
    layers:f.layers.map(l=>({id:l.cast.skill.id,time:l.time,frame:l.frame}))}
}
export function readFrames(seq:Playback,fps:number){
  const frames=[]
  for(let i=0;i<=Math.ceil(seq.span*fps);i++){
    frames.push(sampleAt(seq,i/fps))
  }
  return frames
}

function roleMatrix(runtime:Runtime){
  const matrix:Evidence[]=[]
  for(const content of [warrior,assassin]){
    const base=makeProject(content)
    for(const entry of ['arc','dart','step','glint']){
      const direct=play(runtime,base,entry)
      for(const role of roles){
        const {project,slot}=add(base,entry,role,content.name+'的入口')
        const through=play(runtime,project,activeSlot(project,slot.id).entry)
        assert.deepEqual(through.casts,direct.casts)
        assert.deepEqual(through.sample(.75),direct.sample(.75))
        matrix.push({content:content.name,role,entry,casts:kinds(through)})
      }
    }
  }
  return {routes:matrix.length,examples:matrix}
}

function rebindAndRename(runtime:Runtime,content:Repertoire){
  const first=add(makeProject(content),content.opener,'basic',content.name+'起手')
  const other=add(first.project,'glint','ultimate','最后一招')
  const session=new Session(other.project)
  const before=clone(session.accepted)
  const changed=bindSlot(before,'dart','basic','隔空先手',first.slot.id)
  session.propose(changed)
  const revised=activeSlot(session.current,first.slot.id)
  assert.deepEqual(revised,{...first.slot,entry:'dart',name:'隔空先手'})
  assert.deepEqual(activeSlot(session.current,other.slot.id),other.slot)
  const target=place(session.current,7)
  const preview=play(runtime,target,revised.entry)
  assert.deepEqual(kinds(preview),['flight'])
  const hits=preview.sample(preview.span).contacts.filter(c=>c.target===9)
  assert.equal(hits.length,1)
  assert.ok(hits[0].time>.5)
  session.cancel()
  assert.deepEqual(session.accepted,before)
  session.propose(changed);session.accept()
  session.undo();assert.deepEqual(session.current,before)
  session.redo();assert.deepEqual(session.current,changed)
  const renamed=bindSlot(changed,'dart','basic','还是这束光',first.slot.id)
  assert.deepEqual(renamed.skills,before.skills)
  assert.deepEqual(renamed.graph,before.graph)
  assert.deepEqual(play(runtime,place(renamed,7),'dart').casts,preview.casts)
  return {content:content.name,from:first.slot.entry,to:revised.entry,target:9,hitSeconds:hits[0].time}
}

function branches(runtime:Runtime,content:Repertoire){
  const p=makeProject(content)
  const {project,slot}=add(p,content.opener,'skill',content.name+'的一套动作')
  const near=play(runtime,project,slot.entry),far=play(runtime,place(project,9),slot.entry)
  const touched=near.casts.find(c=>c.behavior?.kind==='launch')!
  const missed=far.casts.find(c=>c.behavior?.kind==='shield')!
  assert.ok(touched?.passive && missed?.passive)
  assert.deepEqual(touched.targets,[9])
  assert.deepEqual(missed.targets,[41])
  assert.ok(!far.casts.some(c=>c.behavior?.kind==='launch'))
  assert.ok(!near.casts.some(c=>c.behavior?.kind==='shield'))
  const height=near.sample(touched.start+.25).motion.find(m=>m.target===9)!.pos.y
  assert.ok(height>.55 && height<=.601)
  assert.equal(far.sample(missed.start+.25).motion.find(m=>m.target===9)!.pos.y,0)
  assert.deepEqual(far.casts.find(c=>c.skill.id==='arc')!.contacts.map(c=>c.target),[-1])
  const shift=content.opener==='step'?near.casts.find(c=>c.skill.id==='arc')!.start:0
  const later=modify(project,'arc',{release:.75,name:'任意名字'})
  const delayed=play(runtime,later,slot.entry)
  assert.equal(delayed.casts.find(c=>c.behavior?.kind==='launch')!.start,shift+.75)
  assert.deepEqual(kinds(delayed),kinds(near))
  return {content:content.name,near:kinds(near),far:kinds(far),peakY:height,
    contactAt:touched.start,editedContactAt:shift+.75,missPassive:missed.start}
}

function repeated(runtime:Runtime){
  const p=makeProject(warrior),a=add(p,'dart','basic','第一束')
  const b=add(a.project,'dart','ultimate','同一束再放一次')
  const outcomes:Evidence[]=[]
  for(const ids of [[a.slot.id,b.slot.id],[a.slot.id,a.slot.id]]){
    const {next,entry}=copyStart(b.project,ids)
    const copies=next.skills.slice(p.skills.length)
    assert.equal(copies.length,2)
    assert.equal(entry,copies[0].id)
    assert.deepEqual(next.ink!.filter(i=>copies.some(c=>c.id===i.skillId)).map(i=>i.strokes),
      [p.ink![0].strokes,p.ink![0].strokes])
    const altered=modify(next,copies[0].id,{release:.9,color:'#ef9933'})
    assert.deepEqual(altered.skills.find(s=>s.id==='dart'),p.skills.find(s=>s.id==='dart'))
    assert.deepEqual(altered.skills.at(-1),copies[1])
    const seq=play(runtime,altered,entry)
    assert.deepEqual(seq.casts.map(c=>c.skill.id),copies.map(c=>c.id))
    assert.deepEqual(seq.sample(seq.span).contacts.map(c=>c.target),[9,9])
    outcomes.push({selectedSlots:ids,original:'dart',copies:copies.map(c=>c.id),castTimes:seq.casts.map(c=>c.start)})
  }
  return {outcomes}
}

function repeatedMotion(runtime:Runtime){
  const p=makeProject(warrior)
  // Original two-key motion for storage and clip metadata tests.
  const bvh=['HIERARCHY','ROOT Root','{',' OFFSET 0 0 0',
    ' CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation',
    ' End Site { OFFSET 0 1 0 }','}','MOTION','Frames: 2','Frame Time: 0.5',
    '0 0 0 0 0 0','0 0 0 5 0 0'].join('\n')
  const clip={source:'clip',index:0,start:0,end:.5,speed:1}
  const source=projectSchema.parse({...p,
    motions:[{id:'clip',filename:'slotcheck.bvh',data:Buffer.from(bvh).toString('base64')}],
    skills:p.skills.map(n=>n.id==='dart'?{...n,animation:clip}:n),
    locks:[{id:'dart',part:'trail'}]})
  const a=add(source,'dart','basic','同一个动作')
  const {next,entry}=copyStart(a.project,[a.slot.id,a.slot.id])
  const copies=next.skills.slice(source.skills.length)
  assert.deepEqual(next.motions,source.motions)
  assert.deepEqual(next.locks.map(l=>l.id),['dart',...copies.map(n=>n.id)])
  assert.deepEqual(copies.map(n=>n.animation),[clip,clip])
  const faster=modify(next,entry,{animation:{...clip,start:.25,speed:2}})
  assert.deepEqual(faster.skills.find(n=>n.id===entry)!.animation,{...clip,start:.25,speed:2})
  assert.deepEqual(faster.skills.at(-1)!.animation,clip)
  assert.deepEqual(faster.skills.find(n=>n.id==='dart')!.animation,clip)
  const seq=play(runtime,faster,entry)
  assert.deepEqual(seq.casts.map(c=>c.skill.id),copies.map(n=>n.id))
  return {motionIds:next.motions!.map(m=>m.id),clips:seq.casts.map(c=>c.skill.animation),
    locks:next.locks.length}
}

function limits(runtime:Runtime){
  const legacy=makeProject(assassin)
  assert.ok(!Object.hasOwn(legacy,'slots'))
  const a=add(legacy,'dart','basic','一束光')
  let filled=a.project
  for(let i=1;i<16;i++) filled=bindSlot(filled,'dart','basic',String(i))
  const full=clone(filled)
  assert.throws(()=>bindSlot(filled,'arc','basic'))
  assert.throws(()=>bindSlot(filled,'absent','ultimate',undefined,a.slot.id))
  assert.throws(()=>bindSlot(filled,'arc','skill',undefined,'missing'))
  assert.deepEqual(filled,full)
  const replaced=bindSlot(filled,'arc','ultimate',undefined,a.slot.id)
  assert.equal(replaced.slots!.length,16)
  assert.equal(activeSlot(replaced,a.slot.id).entry,'arc')
  const ids=Array<string>(16-legacy.skills.length).fill(a.slot.id)
  const {next,entry}=copyStart(a.project,ids)
  assert.equal(next.skills.length,16)
  assert.equal(play(runtime,next,entry).casts.length,ids.length)
  const session=new Session(a.project)
  session.propose(next)
  assert.throws(()=>session.propose(composeSlots(session.accepted,[...ids,a.slot.id])))
  assert.throws(()=>composeSlots(session.accepted,[a.slot.id,'missing']))
  assert.deepEqual(session.accepted,a.project)
  assert.deepEqual(session.current,next)
  session.cancel()
  assert.deepEqual(session.current,a.project)
  return {slots:filled.slots!.length,skills:next.skills.length,copiedCasts:ids.length}
}

function legacyLinks(runtime:Runtime){
  const {graph,...withoutGraph}=makeProject(warrior)
  assert.ok(graph)
  const p=projectSchema.parse({...withoutGraph,skills:withoutGraph.skills.map(s=>
    s.id==='dart'?{...s,link:{next:'arc',when:'finish',wait:.2,passive:false}}:s)})
  const a=add(p,'dart','ultimate','带旧连线的技能')
  const {next,entry}=copyStart(a.project,[a.slot.id])
  const src=play(runtime,p,'dart'),copied=play(runtime,next,entry)
  assert.deepEqual(kinds(copied),kinds(src))
  assert.deepEqual(copied.casts.map(c=>c.start),src.casts.map(c=>c.start))
  assert.deepEqual(copied.sample(copied.span).contacts,src.sample(src.span).contacts)
  assert.ok(next.skills.slice(p.skills.length).every(n=>!n.link))
  const rebound=bindSlot(next,'glint','basic','换个起手',a.slot.id)
  const removed=unbindSlot(rebound,a.slot.id)
  assert.deepEqual(removed.slots,[])
  assert.deepEqual(play(runtime,removed,entry).casts,copied.casts)
  return {source:'dart',starts:src.casts.map(c=>c.start),originalLink:next.skills.find(s=>s.id==='dart')!.link,
    retainedAfterUnbind:copied.casts.map(c=>c.skill.id)}
}

// A valid saved graph can mark both finish connections active, even though a
// behavior node does not occupy the actor in the runtime. Observe this limit
// separately from the promised bind and copy operations.
export function observeFinishFork(runtime:Runtime){
  const p=makeProject(warrior)
  const source=projectSchema.parse({...p,graph:{...p.graph,edges:[
    {from:'arc',to:'dart',when:'finish',wait:0,passive:false},
    {from:'arc',to:'glint',when:'finish',wait:0,passive:false}]}})
  const a=add(source,'arc','skill','横扫后起护罩并放光')
  const b=add(a.project,'step','basic','接上一步')
  const original=play(runtime,b.project,'arc')
  assert.equal(original.casts.find(c=>c.skill.id==='glint')?.passive,true)
  assert.equal(original.casts.find(c=>c.skill.id==='dart')?.passive,false)
  const selection=[a.slot.id,b.slot.id]
  const baseline=copyStart(b.project,[a.slot.id])
  assert.deepEqual(kinds(play(runtime,baseline.next,baseline.entry)),kinds(original))
  const actorBranches=original.casts.map(c=>({id:c.skill.id,passive:c.passive,start:c.start}))
  const before=clone(b.project)
  let joined:Project|undefined,problem:string|undefined
  try{joined=composeSlots(b.project,selection)}
  catch(error){problem=error instanceof Error?error.message:String(error)}
  assert.deepEqual(b.project,before)
  // Compare the exact same work with the shield edge explicitly passive.
  const explicit=projectSchema.parse({...b.project,graph:{...b.project.graph,
    edges:b.project.graph!.edges.map(e=>e.to==='glint'?{...e,passive:true}:e)}})
  assert.deepEqual(play(runtime,explicit,'arc').casts,original.casts)
  const control=copyStart(explicit,selection)
  const controlKinds=kinds(play(runtime,control.next,control.entry))
  assert.ok(controlKinds.includes('dash'))
  if(joined)assert.deepEqual(kinds(play(runtime,joined,joined.skills[source.skills.length].id)),controlKinds)
  return {project:b.project,selection,actorBranches,joined:!!joined,problem,controlKinds}
}

export function composedCase(runtime:Runtime){
  const source=makeProject(assassin)
  const a=add(source,'dart','basic','先放出一束光')
  // arc is an internal entry. Its ancestor step must not be copied.
  const b=add(a.project,'arc','skill','再横扫，命中时挑起')
  const {next,entry}=copyStart(b.project,[a.slot.id,b.slot.id])
  assert.equal(next.skills.length-source.skills.length,4)
  const copies=new Set(next.skills.slice(source.skills.length).map(s=>s.id))
  const near=play(runtime,next,entry),far=play(runtime,place(next,9),entry)
  assert.deepEqual(kinds(near),['flight','sweep','launch'])
  assert.deepEqual(kinds(far),['flight','sweep','shield'])
  assert.ok([...near.casts,...far.casts].every(c=>copies.has(c.skill.id)))
  assert.ok(near.casts.at(-1)!.passive&&far.casts.at(-1)!.passive)
  const sweep=near.casts[1],impact=sweep.start+sweep.skill.release
  const heights=[impact,impact+.25,impact+.5].map(t=>near.sample(t).motion.find(m=>m.target===9)!.pos.y)
  assert.ok(heights.every((h,i)=>Math.abs(h-[0,.6,0][i])<1e-8),JSON.stringify(heights))
  const slot=activeSlot(next,b.slot.id)
  assert.equal(slot.entry,'arc')
  return {project:next,entry,metrics:{copyCount:copies.size,near:kinds(near),far:kinds(far),impact,heights}}
}

export function replay(runtime:Runtime,p:Project,entry:string){
  const before=clone(p)
  const a=play(runtime,p,entry),samples=readFrames(a,p.fps)
  const expected=play(runtime,projectSchema.parse(JSON.parse(JSON.stringify(p))),entry)
  assert.deepEqual(readFrames(expected,p.fps),samples)
  for(let i=samples.length-1;i>=0;i--){
    assert.deepEqual(sampleAt(a,i/p.fps),samples[i])
  }
  assert.deepEqual(p,before)
  return {fps:p.fps,frames:samples.length,casts:kinds(a)}
}

export function runSlotChecks(runtime:Runtime){
  const tests:Record<string,()=>Evidence>={
    'role-matrix':()=>roleMatrix(runtime),
    'warrior-rebind':()=>rebindAndRename(runtime,warrior),
    'assassin-rebind':()=>rebindAndRename(runtime,assassin),
    'warrior-standings':()=>branches(runtime,warrior),
    'assassin-standings':()=>branches(runtime,assassin),
    'repeated-entry':()=>repeated(runtime),
    'shared-motion':()=>repeatedMotion(runtime),
    'capacity':()=>limits(runtime),
    'legacy-link-and-unbind':()=>legacyLinks(runtime),
    'subtree-copy':()=>composedCase(runtime).metrics,
  }
  return Object.entries(tests).map(([id,run])=>{
    try{return {id,passed:true,evidence:run()}}
    catch(error){return {id,passed:false,error:error instanceof Error?error.message:String(error)}}
  })
}
