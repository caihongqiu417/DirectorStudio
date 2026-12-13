import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFileSync} from 'node:fs'
import {createTake} from '../../core/take.mjs'
import {dist} from '../math.mjs'
import {createSystem,auditTake} from '../index.mjs'
import {shot,compile,portable,project,createEditSession} from './model.mjs'

test('reject malformed motion, incorrect project clock and incompatible versions',()=>{
  assert.throws(()=>shot({format:'cine/actor-edit@2'}),/版本/)
  assert.throws(()=>shot({fps:0,raw:[]}),/帧率/)
  assert.throws(()=>shot({fps:30,raw:[{Pelvis:[0,NaN,0]}]}),/Pelvis/)
  assert.throws(()=>shot({fps:30,raw:[]}),/18000/)
})

if(process.env.ACTOR_REPORTS){
  const data=name=>JSON.parse(readFileSync(join(process.env.ACTOR_REPORTS,name+'.json'),'utf8'))
  test('edited shot, project reload and transfer to core preserve the approved pose',()=>{
    const source=shot(data('original'))
    const editor=createEditSession(source)
    const preview=editor.propose({...source.edit,height:.48})
    assert.equal(editor.project.height,.38)
    editor.approve(preview.id)
    const reopened=shot(JSON.parse(JSON.stringify(project(source,editor.project))))
    const clip=compile(reopened,reopened.edit)
    const transfer=createTake(portable(reopened,clip),{actors:createSystem})
    try{
      const expected=data('high')
      for(const i of [140,69,345,446,74,523,0]){
        assert.deepEqual(transfer.at(i).actors[0].joints,clip.solved[i])
        for(const k of Object.keys(clip.solved[i]))assert.ok(dist(clip.solved[i][k],expected.actors[i].joints[k])<1e-9)
      }
    }finally{transfer.dispose()}
    editor.approve(editor.undo().id)
    assert.deepEqual(editor.project,source.edit)
    const off=compile(source,{...source.edit,enabled:false})
    assert.deepEqual(portable(source,off).systems,{})
    assert.deepEqual(off.input,off.solved)
  })
  test('independent sweep, body lengths, support and release checks on all seated variants',()=>{
    for(const label of ['original','low','raised','high','moved','pad','back']){
      const take=data(label)
      const result=auditTake(take)
      assert.deepEqual(result.issues.map(x=>[x.type,x.tick]),[['stillNearAtRelease',71],['stillNearAtRelease',73]],label)
      const hands=result.boxes[0].supports.filter(x=>x.kind==='hand')
      for(const contact of hands){
        const {release,maxTargetError}=contact.solved
        assert.ok(release.event&&release.firstClear===release.tick+1)
        assert.ok(maxTargetError.value<.0001)
        const pin=take.channels[contact.start].contacts.find(c=>c.kind==='hand'&&c.side===contact.side)
        assert.ok(pin.slide)
      }
    }
  })
  test('motion that passes through the actor exposes both final sweeps to consumers',()=>{
    const take=data('pass')
    const independent=auditTake(take).issues.filter(h=>h.type==='sphereSweep')
    assert.equal(independent.length,2)
    for(const hit of independent){
      const row=take.channels[hit.tick].sweeps.find(s=>s.bodyId===hit.bodyId&&s.probe===hit.probe)
      assert.ok(row.sweptOnly&&row.endGap>0&&row.gap<0)
      assert.ok(Math.abs(row.gap-hit.closest.value)<1e-8)
      assert.ok(Math.abs(row.fraction-hit.fraction)<1e-8)
    }
  })
}
