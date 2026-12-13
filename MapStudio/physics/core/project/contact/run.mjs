// Verification fixture. Supply a directory from sample.py --measure-asset.
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {createTake,createSession} from '../../../index.mjs'
import {bake} from '../../studio/bake.mjs'
import {choices,choose,track} from '../model.mjs'
import {readPack,sha} from '../pack.mjs'
import {fromPackage,savePackage} from '../browser.mjs'
import {contactTake} from './prepare.mjs'
const dir=resolve(process.argv[2]),out=await mkdtemp(join(dir,'../replay-'))
console.log(out)
const load=async file=>JSON.parse(await readFile(join(dir,file),'utf8'))
const save=(file,data)=>writeFile(join(out,file),data instanceof Uint8Array?data:JSON.stringify(data),{flag:'wx'})
const report=await load('report.json'),measure=await load('measure.unity.json')
const measured=measure.props.find(p=>p.id==='measure')
const calibration=await readPack(await readFile(join(dir,'measure.directorpack')))
assert.equal(calibration.signature,report.measure.sha)
const asset=calibration.doc.props.find(p=>p.id===measured.id).asset
const stats=[]
const render=take=>bake(createTake(take),undefined,take)
for(const i of Object.keys(report).filter(k=>/^\d+$/.test(k))){
  const file=i+'.directorpack',bytes=await readFile(join(dir,file))
  const data=await load(i+'.unity.json')
  const take=await contactTake({bytes,signature:report[i].sha,file,data,asset,name:'试拍木箱',id:'trial-item',measured})
  const control=choices(take)[0]
  const original=render(take)
  await save(i+'.original.take.json',take)
  for(const [label,offset] of [['on',[0,0,0]],['off',[0,0,.85]]]){
    const session=createSession(take)
    const preview=session.propose(choose(take,{...control,value:offset}))
    const cache=render(preview.project)
    const expected=track(preview.project,cache)
    const at=f=>f.position
    const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
    const displacement=distance(at(expected[0]),at(expected.at(-1)))
    const hits=cache.frames.filter(f=>f.flags[2]).map(f=>f.tick)
    const row={i,label,displacement,hits}
    console.log(row)
    assert.equal(hits.length>0,label==='on')
    assert(label==='on'?displacement>.04:displacement<.003)
    const player=createTake(preview.project)
    try{
      for(const f of cache.frames.toReversed()){
        const body=player.at(f.tick).bodies.find(p=>p.id===control.id)
        assert.deepEqual(body.position,f.bodies.find(p=>p.id===control.id).position)
      }
    }finally{player.dispose()}
    assert.deepEqual(session.project,take)
    const edited=session.approve(preview.id)
    const result=await savePackage(edited,cache)
    const again=await fromPackage(result,file,[take])
    again.validate(render(again.source))
    const stem=i+'-'+label
    await save(stem+'.directorpack',result)
    await save(stem+'.take.json',edited)
    await save(stem+'.frames.json',expected)
    const undo=session.undo()
    assert.equal(await sha(await savePackage(session.approve(undo.id),original)),report[i].sha)
    assert.equal(await sha(await readFile(join(dir,file))),report[i].sha)
    stats.push({...row,copy:await sha(result),undo:true,rewind:true})
  }
}
await save('report.json',stats)
