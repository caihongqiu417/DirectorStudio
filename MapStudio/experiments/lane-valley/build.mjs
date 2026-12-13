// Run via node --import tsx. No writes to the shared dist or input files.
import { compose,disconnect } from './plan.ts'
import { valley,depot } from './content.ts'
import { writeFileSync,readFileSync,mkdirSync } from 'node:fs'
import { resolve,join } from 'node:path'
import { zipSync,strToU8,unzipSync,strFromU8 } from 'fflate'
import { Session } from '../../sdk/index.ts'
import assert from 'node:assert/strict'
const out=resolve(process.env.LANE_OUT)
mkdirSync(out,{recursive:true})
const save=(name,w)=>writeFileSync(join(out,name+'.zaojing'),zipSync({'world.json':strToU8(JSON.stringify(w,null,2))},{level:4}))
const open=name=>new Session(JSON.parse(strFromU8(unzipSync(readFileSync(join(out,name+'.zaojing')))['world.json'])))
for(const [p,name,edge] of [[valley,'scene','cross'],[depot,'yard','deck']]){
  if(process.argv[2]&&process.argv[2]!==name)continue
  const {session,steps,navigation}=compose(p)
  const changes=[]
  let step=0
  save(name+'-0',session.world)
  // This driver plays the author in an isolated new document. Each
  // checkpoint stores only an approved revision, never a pending draft.
  for(const {ops,label} of steps){
    const before=session.world,draft=session.propose(ops,label)
    assert.equal(session.world,before)
    changes.push({label,diff:draft.diff})
    session.approve(draft.id)
    save(name+'-'+(++step),session.world)
  }
  save(name,session.world)
  writeFileSync(join(out,name+'-steps.json'),JSON.stringify(changes,null,2))
  writeFileSync(join(out,name+'-nav.json'),JSON.stringify(navigation,null,2))
  const test=open(name)
  assert.deepEqual(session.world,test.world)
  const a=disconnect(test,edge)
  assert.deepEqual(a.diff.removed,[edge])
  test.discard(a.id)
  assert.equal(test.revision,0)
  test.approve(disconnect(test,edge).id)
  save(name+'-closed',test.world)
  test.approve(test.undo().id)
  assert.deepEqual(session.world,test.world)
  test.approve(test.redo().id)
  assert.deepEqual(open(name+'-closed').world,test.world)
  test.approve(test.undo().id)
  assert.deepEqual(test.world,session.world)
  console.log(name,test.world.nodes.length,'open/discard/close/undo/redo/reopen OK')
}
