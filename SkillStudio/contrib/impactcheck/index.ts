import assert from 'node:assert/strict'
import {changes,createSkill,emptyProject,modify,projectSchema,Session,type Project} from '../../sdk/document.js'
import {bindSlot,composeSlots} from '../../sdk/loadout.js'
import {createInputQueue} from '../../sdk/inputqueue.js'
import {createStrike} from '../../sdk/fighter.js'
import type {Skill} from '../../sdk/model.js'
import type {Runtime} from '../../sdk/runtime.js'
import {compare,trace} from './probe.js'

type Expression=NonNullable<Skill['expression']>
const neutral:Expression={weight:1,amplitude:1,shade:'light'}
const probes:Expression[]=[
  neutral,{...neutral,weight:.4},{...neutral,weight:1.8},
  {...neutral,amplitude:.4},{...neutral,amplitude:1.8},{...neutral,shade:'ink'},
  {weight:1.8,amplitude:.4,shade:'ink'},{weight:.4,amplitude:1.8,shade:'light'}
]

function edit(p:Project,id:string,expression:Expression){
  const before=structuredClone(p)
  const result=modify(p,id,{expression})
  assert.deepEqual(p,before,'修改写回了来源工程')
  assert.deepEqual(result,{...before,skills:before.skills.map(s=>s.id===id?{...s,expression}:s)},
    '表现修改改变了其他节点或参数')
  return result
}

/** entry can be the ancestor of the node being restyled. */
export function runImpactChecks(runtime:Runtime,p:Project,entry:string,node:string){
  const before=trace(runtime,p,entry)
  assert.ok(before.castLog.some(c=>c.id===node),'所改节点没有参与回放')
  for(const expression of probes){
    const edited=edit(p,node,expression)
    compare(before,trace(runtime,edited,entry))
  }
  return {entry,node,variants:probes.length,samplesPerVariant:before.samples.length,
    casts:before.castLog.map(c=>c.id),
    hits:before.castLog.flatMap(c=>c.contacts.map(h=>({id:c.id,target:h.target,seconds:c.start+h.time})))}
}

export function limits(p:Project){
  const invalid=[{...neutral,weight:.399},{...neutral,weight:1.801},
    {...neutral,amplitude:.399},{...neutral,amplitude:1.801},{...neutral,shade:'red'},
    {...neutral,weight:NaN},{...neutral,amplitude:Infinity}]
  for(const expression of invalid){
    const raw={...p,skills:p.skills.map(s=>s.id==='arc'?{...s,expression}:s)}
    assert.equal(projectSchema.safeParse(raw).success,false,JSON.stringify(expression))
  }
  return {rejected:invalid.length}
}

export function lockedEdits(p:Project){
  const id='arc'
  const draft=edit(p,id,neutral)
  const skill=(project:Project)=>project.skills.find(n=>n.id===id)!
  const source=skill(draft)
  const weight={...neutral,weight:1.8}
  const amplitude={...neutral,amplitude:.4}
  const ink:Expression={...neutral,shade:'ink'}
  const action=projectSchema.parse({...draft,locks:[{id,part:'action'}]})
  const body=projectSchema.parse({...draft,locks:[{id,part:'body'}]})
  for(const visual of [weight,amplitude]){
    assert.throws(()=>modify(action,id,{expression:visual}))
    assert.deepEqual(changes(source,skill(edit(body,id,visual))),['action'])
  }
  assert.throws(()=>modify(body,id,{expression:ink}))
  const shadeDelta=changes(source,skill(edit(action,id,ink)))
  assert.deepEqual(shadeDelta,['color'])
  return {weightAndAmplitude:'action',shade:'body',shadeDelta}
}

export function newDefault(runtime:Runtime){
  const session=new Session(emptyProject())
  const node=createSkill('先放出一束光','new-default')
  session.propose({...session.accepted,skills:[node]})
  session.accept()
  assert.equal(typeof node.impact,'boolean')
  const setting=node.expression
  if(setting){
    assert.ok(setting.weight>=.4&&setting.weight<=1.8)
    assert.ok(setting.amplitude>=.4&&setting.amplitude<=1.8)
    assert.ok(setting.shade==='light'||setting.shade==='ink')
  }
  const before=trace(runtime,session.accepted,node.id)
  const altered=edit(session.accepted,node.id,{weight:1.8,amplitude:.4,shade:'ink'})
  compare(before,trace(runtime,altered,node.id))
  return {stored:setting??null,bloom:node.impact,span:before.span,casts:before.castLog.length}
}

export function meleeChain(runtime:Runtime,p:Project){
  const basic={...createStrike('basic'),id:'opener'}
  const heavy={...createStrike('heavy'),id:'follow'}
  const session=new Session(emptyProject())
  session.propose({...session.accepted,aim:p.aim,actors:p.actors,skills:[basic,heavy],previewEntry:basic.id,
    graph:{positions:{},edges:[{from:basic.id,to:heavy.id,when:'finish',wait:0,passive:false}]}})
  session.accept()
  const expected=trace(runtime,session.accepted,basic.id)
  assert.equal(expected.castLog[1].start,basic.melee!.chain)
  const work=edit(edit(session.accepted,basic.id,{weight:1.8,amplitude:.4,shade:'ink'}),
    heavy.id,{weight:.4,amplitude:1.8,shade:'light'})
  session.propose(work)
  session.accept()
  compare(expected,trace(runtime,session.accepted,basic.id))
  return {project:session.accepted,chainAt:expected.castLog[1].start,
    releases:expected.castLog.map(c=>c.start+c.release),
    targets:expected.castLog.map(c=>c.contacts.map(h=>h.target))}
}

/** Prove that the comparisons respond to a real mechanical change. */
export function controls(runtime:Runtime,p:Project){
  const clean=trace(runtime,p,'arc')
  const hitTime=(result:typeof clean)=>result.castLog[0].contacts[0].time
  assert.equal(clean.castLog[0].contacts[0].target,9)
  const late=trace(runtime,modify(p,'arc',{release:.75}),'arc')
  const small=trace(runtime,modify(p,'arc',{area:.2}),'arc')
  assert.equal(hitTime(late)-hitTime(clean),.25)
  assert.equal(small.castLog[0].contacts[0].target,-1)
  return {before:hitTime(clean),later:hitTime(late),smallArea:small.castLog[0].contacts[0].target}
}

export function liveInputs(runtime:Runtime,p:Project){
  const bound=bindSlot(p,'arc','basic','挥一下')
  const slotId=bound.slots![0].id
  function exercise(styled:boolean){
    const initial=styled?edit(bound,'arc',{weight:.4,amplitude:1.8,shade:'ink'}):bound
    const queue=createInputQueue(initial,runtime)
    assert.equal(queue.enqueue({id:'first',slotId,at:0}),'queued')
    const first=queue.advance(0)[0]
    assert.ok(first.kind==='started')
    const oldStyle=structuredClone(first.play.sequence.casts[0].skill.expression)
    assert.equal(queue.enqueue({id:'pending',slotId,at:.9}),'queued')
    const updated=styled?edit(initial,'arc',{weight:1.8,amplitude:.4,shade:'light'}):initial
    assert.deepEqual(queue.setProject(updated),[])
    assert.deepEqual(queue.live()[0].sequence.casts[0].skill.expression,oldStyle)
    const rebound=bindSlot(updated,'dart','ultimate','换这束光',slotId)
    const rejected=queue.setProject(rebound)
    assert.ok(rejected.length===1&&rejected[0].kind==='rejected'&&rejected[0].reason==='rebound')
    assert.equal(queue.enqueue({id:'new',slotId,at:1.1}),'queued')
    const second=queue.advance(1.1)[0]
    assert.ok(second.kind==='started'&&second.entry==='dart')
    return {oldEntry:first.entry,newEntry:second.entry,start:second.at,mode:second.mode,
      window:queue.window(slotId),firstContacts:first.play.sequence.casts[0].contacts,
      secondContacts:second.play.sequence.casts[0].contacts,rejected}
  }
  const original=exercise(false)
  assert.deepEqual(exercise(true),original)
  return original
}

export function editComposition(runtime:Runtime,legacy:Project){
  const ink:Expression={weight:1.8,amplitude:.4,shade:'ink'}
  const lit:Expression={weight:.4,amplitude:1.8,shade:'light'}
  const source=edit(edit(legacy,'arc',ink),'dart',lit)
  const one=bindSlot(source,'arc','basic','先挥一下')
  const slots=bindSlot(one,'dart','ultimate','再放一束光')
  const [a,b]=slots.slots!
  const assembled=composeSlots(slots,[a.id,b.id,a.id])
  const entry=assembled.skills[slots.skills.length].id
  assert.equal(entry,assembled.previewEntry)
  const copies=assembled.skills.slice(slots.skills.length)
  const arcs=copies.filter(s=>s.pattern==='sweep')
  assert.equal(arcs.length,2)
  assert.deepEqual(arcs.map(s=>s.expression),[ink,ink])
  assert.deepEqual(copies.find(s=>s.name===source.skills.find(s=>s.id==='dart')!.name)!.expression,lit)
  const initial=trace(runtime,assembled,entry)
  assert.equal(initial.castLog.filter(c=>arcs.some(s=>s.id===c.id)).length,2)
  const session=new Session(assembled)
  const proposal=edit(session.accepted,arcs[0].id,{...ink,amplitude:1.8})
  session.propose(proposal)
  compare(initial,trace(runtime,session.current,entry))
  session.cancel()
  assert.deepEqual(session.accepted,assembled)
  session.propose(proposal)
  session.accept()
  session.undo()
  assert.deepEqual(session.current,assembled)
  session.redo()
  assert.deepEqual(session.current,proposal)
  // Rebind the same stable slot to another entry and another role.
  const rebound=bindSlot(session.current,'dart','skill','改用这束光',a.id)
  assert.deepEqual(rebound.skills,session.accepted.skills)
  assert.deepEqual(rebound.slots!.find(s=>s.id===b.id),b)
  const changedSlot=rebound.slots!.find(s=>s.id===a.id)!
  assert.equal(changedSlot.role,'skill')
  assert.equal(changedSlot.entry,'dart')
  compare(trace(runtime,source,'dart'),trace(runtime,rebound,changedSlot.entry))
  compare(initial,trace(runtime,rebound,entry))
  const again=composeSlots(rebound,[a.id,b.id])
  const newCopies=again.skills.slice(rebound.skills.length)
  assert.deepEqual(newCopies.map(n=>n.expression),[lit,lit])
  assert.deepEqual(again.skills.slice(0,rebound.skills.length),rebound.skills)
  const second=trace(runtime,again,newCopies[0].id)
  assert.deepEqual(second.castLog.map(c=>c.id),newCopies.map(n=>n.id))
  const finalProject={...again,previewEntry:entry}
  session.propose(finalProject)
  session.accept()
  compare(initial,trace(runtime,session.accepted,entry))
  return {project:session.accepted,entry,secondEntry:newCopies[0].id,
    summary:{sourceNodes:source.skills.length,firstCopies:copies.length,secondCopies:newCopies.length,
      firstArc:arcs[0].id,otherArc:arcs[1].id,slot:a.id,span:initial.span}}
}
