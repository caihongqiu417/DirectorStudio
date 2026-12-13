// Assemble isolated verification copies. The original template embeds the
// library archive exactly once, before any prop or surface drive was added.
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createTake,createSession} from '../../../index.mjs'
import {bake} from '../../studio/bake.mjs'
import {choose,choices,track} from '../model.mjs'
import {fromPackage,savePackage} from '../browser.mjs'
import {sha,readPack} from '../pack.mjs'

const [dir,binding,reference,radius='4',frequency='240']=process.argv.slice(2)
const out=await mkdtemp(join(binding,'../library-'))
console.log(out)
const read=async (base,file)=>JSON.parse(await readFile(join(base,file+'.json'),'utf8'))
const save=(file,data)=>writeFile(join(out,file),data instanceof Uint8Array?data:JSON.stringify(data),{flag:'wx'})
const render=p=>bake(createTake(p),undefined,p)
const results=[]
const report=await read(dir,'report')
for(const i of new Set(report.map(r=>r.i))){
  const source=await read(dir,i+'.original.take')
  const parts=await read(binding,'walk-'+i)
  const on=await readPack(await readFile(join(dir,i+'-on.directorpack')))
  const old=choose(source,choices(source)[0])
  assert.equal(on.signature,parts.sampleSHA256)
  assert.equal(await sha(await savePackage(old,render(old))),on.signature)
  const n=source.native
  const margin=Number(radius)/1000,hz=Number(frequency)
  n.fitted={parts,margin,hz,source:n.signature,outputId:n.id+'-surface'}
  source.metadata.description='选“按鞋服碰撞”试拍，或用“摆放”对照原关节球。沿 Z 挪开 85 厘米再试。移动后需另查鞋服与道具表面。'
  const opt=choices(source).findIndex(c=>c.fitted)
  const session=createSession(source)
  for(const row of report.filter(r=>r.i===i)){
    const {label}=row
    const base=await read(dir,i+'-'+label+'.take')
    const trial=choose(source,{...choices(source)[opt],value:base.native.active.offset})
    const draft=session.propose(trial)
    const cache=render(draft.project)
    assert(cache.frames.every(f=>f.bodies.length<5))
    const expected=track(trial,cache)
    if(label==='on'){
      const data=await read(reference,i+'-'+radius+','+frequency)
      // The viewport normalizes Rapier's single-precision rotations before
      // applying the mesh pivot. Compare in world space after normalization.
      assert.equal(data.frames.length,expected.length)
      for(const [tick,f] of expected.entries()){
        const ref=data.frames[tick]
        assert.equal(ref.tick,tick)
        assert.equal(ref.id,f.id)
        assert.deepEqual(ref.scale,f.scale)
        assert(Math.hypot(...ref.position.map((v,k)=>v-f.position[k]))<1e-6)
        assert.deepEqual(ref.rotation.map(v=>v/Math.hypot(...ref.rotation)),f.rotation)
      }
    }
    const hits=cache.frames.filter(f=>f.flags[2]).map(f=>f.tick)
    assert.equal(!!hits.length,!!row.hits.length)
    assert.deepEqual(session.project,source)
    const copy=await savePackage(session.approve(draft.id),cache)
    const file=i+'-'+label
    const pkg=await readPack(copy)
    const again=await fromPackage(copy,file+'.directorpack',[source])
    assert.equal(again.source.native.active.outputId,n.fitted.outputId)
    again.validate(render(again.source))
    const plain=choose(again.source,{...choices(again.source)[0],value:base.native.active.offset})
    assert.equal(await sha(await savePackage(plain,render(plain))),row.copy)
    const undo=session.approve(session.undo().id)
    assert.equal(await sha(await savePackage(undo,render(undo))),source.native.signature)
    assert.deepEqual(pkg.doc.actors,on.doc.actors)
    const displacement=Math.hypot(...expected[0].position.map((v,k)=>v-expected.at(-1).position[k]))
    const summary={i,label,hits,displacement,copy:pkg.signature,choice:opt,undo:true,original:row.copy,ms:cache.ms}
    await save(file+'.directorpack',copy)
    await save(file+'.take.json',trial)
    await save(file+'.frames.json',expected)
    results.push(summary)
    console.log(file,hits,displacement,pkg.signature)
  }
  await save(i+'.original.take.json',source)
}
await save('report.json',results)
