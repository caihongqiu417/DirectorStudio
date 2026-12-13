import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {newCopy,undoCopy,preview} from './candidate.mjs'
import {readPack,sha} from '../pack.mjs'

const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const name=process.env.EARLY_CANDIDATE??'candidate-cy3h7ynk'
assert(/^candidate-[\w-]+$/.test(name))
for(const i of [0,1]){
  const source=await readFile(join(root,'copy-bJRbtJ',i+'.directorpack'))
  const pack=await readPack(source)
  const original=structuredClone(pack.doc)
  const plan=JSON.parse(await readFile(join(root,'early',name,'early'+i+'.plan.json'),'utf8'))
  const approved=await readFile(join(root,'early',name,'early'+i+'.directorpack'))
  test('copy/undo '+i,async()=>{
    const bytes=await newCopy(source,plan)
    const output=await readPack(bytes)
    assert.equal(await sha(approved),plan.copy)
    assert.equal(await sha(bytes),plan.copy)
    assert.deepEqual(output.doc,preview(pack.doc,plan.edits))
    assert.deepEqual(pack.doc,original)
    assert.deepEqual(output.doc.props,original.props)
    assert.deepEqual(output.doc.handoffs,original.handoffs)
    assert.deepEqual(Buffer.from(await undoCopy(bytes,source,plan)),source)
    await assert.rejects(undoCopy(source,source,plan))
    await assert.rejects(newCopy(approved,plan))
  })
  test('reject invalid edit windows '+i,()=>{
    for(const patch of [{fadeOut:0},{fadeIn:-1},{start:original.handoffs[0].frame},{weight:2}]){
      const edits=structuredClone(plan.edits)
      Object.assign(edits[0].key,patch)
      assert.throws(()=>preview(original,edits))
    }
    assert.throws(()=>preview(original,[...plan.edits,...plan.edits]))
    assert.throws(()=>preview(original,[{...plan.edits[0],actor:"unknown"}]))
  })
}
