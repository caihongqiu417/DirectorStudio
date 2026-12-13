import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {createTake,createSession} from '../../index.mjs'
import {prepare} from './prepare.mjs'
import {choose,choices,track} from './model.mjs'
import {readPack,exportCopy,sha} from './pack.mjs'
import {bake} from '../studio/bake.mjs'

const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const samples=process.argv[2]??join(root,'player/samples-frefgbgz')
const corrections=process.argv[3]??join(root,'player/read-yqcorf3f')
const read=async file=>JSON.parse(await readFile(join(samples,file+'.json'),'utf8'))
const repo=resolve(import.meta.dirname,'../../../../Tools')
const paths=['Verification/PropRecast/罗盘·双人交接','Verification/PropRecast/青釉杯·双人交接','Guide/练习作品/自选握点·青釉杯']
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'copy-'))
console.log(out)
const write=(file,x)=>writeFile(join(out,file),x,{flag:'wx'})
const save=(file,x)=>write(file+'.json',JSON.stringify(x))
const reports=[]
for(const [index,uri] of paths.entries()){
  const path=join(repo,uri+'.directorpack')
  const original=await readFile(path)
  const baseline=await read(index===2?'wear-read':index+'-read')
  const variants=index===2?[]:await Promise.all(['retreat11','retreatAuthor','retreat12','retreat10','retreat8','retreat6'].map(k=>read(index+'-'+k)))
  const ease=index===2?undefined:{
    key:JSON.parse(await readFile(join(corrections,index+'-pose-100-6.key.json'),'utf8')),
    capture:JSON.parse(await readFile(join(corrections,index+'-pose-100-6.json'),'utf8'))}
  const take=await prepare(path,baseline,variants,{ease})
  const session=createSession(take)
  await save(index+'.original.take',take)
  const c=choices(take)[0]
  const preview=session.propose(choose(take,{...c,value:15}))
  const edited=preview.project
  const clip=createTake(edited)
  const cache=bake(clip,undefined,edited)
  const frames=track(edited,cache)
  const replay=createTake(edited)
  try{
    for(const f of frames.toReversed()){
      const b=replay.at(f.tick).bodies.find(b=>b.id===f.id)
      assert.deepEqual(f.position,b.position)
      assert.deepEqual(f.rotation,b.rotation)
    }
  }finally{replay.dispose()}
  assert.deepEqual(session.project,take)
  const approved=session.approve(preview.id)
  const output=await exportCopy(original,approved.native.active,frames)
  const verified=await readPack(output)
  await write(index+'.directorpack',output)
  if(ease)await save(index+'.pose',ease.key)
  await save(index+'.frames',frames)
  await save(index+'.approved.take',approved)
  const undo=session.undo()
  session.approve(undo.id)
  assert.deepEqual(session.project,take)
  const restored=await exportCopy(original,session.project.native,[])
  assert.equal(await sha(restored),await sha(original))
  assert.deepEqual(await readFile(path),original)
  const result={index,source:take.native.signature,copy:verified.signature,plan:approved.native.active,
    count:frames.length,impact:cache.frames.find(f=>f.flags[14])?.tick,undo:true,reverse:frames.length}
  reports.push(result)
  console.log(result)
}
await save('report',reports)
