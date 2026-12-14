// Replay only the local, digest-matched comparison clips, with no network or GPU.
import {readFile,mkdtemp} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {offline,watch} from '../desk/play.mjs'

const dir=resolve(process.argv[2])
const control=process.argv.includes('--control')
const out=await mkdtemp(join(dir,'watch-'))
console.log(out)
const bytes=await readFile(join(dir,'film.json'))
const hash=b=>createHash('sha256').update(b).digest('hex')
const rows=JSON.parse(bytes)
const expected=new Map()
for(const row of rows){
  assert.equal(row.sameInput,control)
  for(const key of ['duration','frame','fps'])assert.equal(row.original[key],row.candidate[key])
  assert.equal(row.original.copy===row.candidate.copy,control)
  assert.equal(row.original.fps,24)
  for(const side of ['front','reverse']){
    const key=row.label+'-'+side,file=key+'.mp4'
    assert(!expected.has(file))
    assert.equal(hash(await readFile(join(dir,file))),row.views[key])
    expected.set(file,{...row.original,sha:row.views[key]})
  }
}
await offline(out,async(page,info)=>{
  info.control=control
  info.film=hash(bytes)
  await watch(page,info,dir,out)
  assert.equal(info.movies.length,expected.size)
  for(const clip of info.movies){
    const proof=expected.get(clip.file)
    assert.equal(hash(await readFile(join(dir,clip.file))),proof.sha)
    assert.equal(clip.count,proof.duration)
    assert.equal(clip.fps,proof.fps)
    assert.equal(clip.ended,true)
    assert.equal(clip.rate,1)
  }
})
