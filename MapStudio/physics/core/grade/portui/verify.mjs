// Evidence-only check. No browser, decoder or SDK required.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
const root=process.argv[2]
if(!root)throw Error('请提供审片目录')
const sha=data=>createHash('sha256').update(data).digest('hex')
const hash=data=>sha(JSON.stringify(data))
const bytes=name=>readFile(join(root,name))
const doc=async name=>JSON.parse(await bytes(name))
const result=await doc('results.json')
assert.equal(result.passed,true)
assert.deepEqual(result.errors,[])
assert.deepEqual(result.network,[])
assert.equal(result.tests.length,4)
const original=await Promise.all(result.tests.map(t=>doc(t.i+'-before.take.json')))
const box=t=>t.systems.rigid.bodies.find(b=>b.id===t.metadata.port.extras.crate)
for(const [i,t] of result.tests.entries()){
  assert(t.passed&&t.i===i)
  const after=await doc(i+'-after.take.json'),before=original[i]
  for(const [stage,record] of Object.entries(t.exports)){
    if(record.kept)assert.equal(sha(await bytes(i+'-'+stage+'.take.json')),record.sha)
    assert.equal(record.sha,record.expected)
  }
  for(const stage of ['before','discard','undo'])assert.equal(t.exports[stage].sha,hash(before))
  for(const stage of ['after','redo','reopen'])assert.equal(t.exports[stage].sha,hash(after))
  assert.notEqual(hash(before),hash(after))
  assert.equal(before.fps,t.fps)
  assert.equal(after.frames.length,t.frames)
  assert.equal(hash(before.metadata.port),hash(after.metadata.port))
  if(i<3){
    const target=original[[1,2,1][i]]
    assert.equal(hash(after.frames),hash(target.frames))
    assert.equal(t.reopened,result.tests[[1,2,1][i]].origin)
    assert(Math.hypot(...box(after).position.map((x,k)=>x-box(target).position[k]))<1e-10)
    if(i!==0)assert.equal(hash(before.frames),hash(after.frames))
    else assert.equal(hash(before.systems.rigid),hash(after.systems.rigid))
  }else{
    const calf=await doc('3-calf.take.json')
    assert.equal(hash(calf.systems),hash(original[0].systems))
    assert.equal(hash(calf.frames),hash(original[0].frames))
  }
}
const films=result.movies??[]
if(films.length){
  assert.equal(films.length,6)
  for(let i=0;i<3;i++)for(const view of ['front','reverse']){
    const m=films.find(x=>x.name===i+'-'+view+'.mp4')
    const {fps,frames}=result.tests[i]
    assert.equal(sha(await bytes(m.name)),m.sha)
    assert.equal(+m.video.nb_frames,frames)
    assert.equal(m.video.avg_frame_rate,fps+'/1')
    assert.equal(m.video.color_range,'tv')
    assert.equal(m.video.color_space,'bt709')
    assert.equal(m.played.ended,true)
    assert.equal(m.played.rate,1)
    assert(Math.abs(m.played.duration-frames/fps)<.01)
  }
}
console.log(JSON.stringify({takes:original.length,exports:result.tests.reduce((n,t)=>n+Object.keys(t.exports).length,0),
  films:films.length,frames:films.reduce((n,m)=>n+(+m.video.nb_frames),0),
  dropped:films.map(m=>m.played.dropped)}))
