// Optional integration example for the independent core. Save only authored
// frames, shapes and cues. Solver state belongs to the private preview.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {createSession,createTake} from '../core/take.mjs'
import {createSystem,home} from './index.mjs'
import {sampleFrame} from './takes.mjs'

const review=resolve(home,'review'), dest=resolve(review,'timeline')
mkdirSync(dest,{recursive:true})
const read=name=>JSON.parse(readFileSync(resolve(review,name+'.project.json'),'utf8'))
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
function author(project){
  const {fps,config}=project
  const bodies=config.bodies.map(b=>({rotation:[0,0,0,1],...b}))
  const frames=Array.from({length:project.frames},(_,i)=>{
    const {actors,events}=sampleFrame(project,i)
    return {actors,events}
  })
  return {format:'cine/take@1',fps,frames,bodies,systems:{rigid:config},
    dynamicIds:bodies.filter(b=>b.mode==='dynamic'||(!b.mode&&b.mass>0)).map(b=>b.id)}
}
function replay(source) {
  const take=createTake(source,{rigid:createSystem})
  try {
    const frames=source.frames.map((_,i)=>take.at(i))
    const indices=[.75,.33,.1,1].map(x=>Math.round((frames.length-1)*x))
    for (const i of indices) assert.deepEqual(take.at(i),frames[i])
    return {sha256:hash(frames),checkpoints:take.checkpoints,seek:indices}
  } finally {take.dispose()}
}

const report=[]
for(const [base,variant] of [['counter','mass'],['cabinet','clear']]){
  const session=createSession({format:'cine/take@1',fps:24,frames:[],systems:{}})
  const original=session.propose(author(read(base)))
  const first=replay(original.project)
  assert.equal(session.project.frames.length,0)
  // Only this disposable fixture is being edited. No live project is loaded.
  const approved=session.approve(original.id)
  const edited=session.propose(author(read(variant)))
  const second=replay(edited.project)
  assert.deepEqual(session.project,approved)
  assert.notEqual(first.sha256,second.sha256)
  session.approve(edited.id)
  const undo=session.undo()
  const restored=session.approve(undo.id)
  const redo=session.redo()
  const changed=session.approve(redo.id)
  for(const [name,state,expected] of [[base,approved,first],[variant,edited.project,second],
    [base+'-undo',restored,first],[base+'-redo',changed,second]]){
    const path=resolve(dest,name+'.take.json')
    writeFileSync(path,JSON.stringify(state))
    const reopened=JSON.parse(readFileSync(path,'utf8'))
    assert.deepEqual(reopened,state)
    const result=replay(reopened)
    assert.equal(result.sha256,expected.sha256)
    report.push({name,source:hash(reopened),...result})
    console.log(name,result.sha256.slice(0,14))
  }
}
writeFileSync(resolve(dest,'report.json'),JSON.stringify(report,null,2))
