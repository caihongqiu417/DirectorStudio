// Recheck the delivered encoded files and play to ended at 1x in one offline browser.
import {offline,watch} from '../desk/play.mjs'
import {readFile,mkdtemp} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const dir=resolve(process.argv[2])
const manifest=JSON.parse(await readFile(join(dir,'film.json'),'utf8'))
const sha=async f=>createHash('sha256').update(await readFile(f)).digest('hex')
assert.equal(Object.keys(manifest.movies).length,2*manifest.sources.length)
for(const [i,caseInfo] of manifest.sources.entries()){
  const {inputs,metrics}=caseInfo
  assert.deepEqual(inputs.map(v=>v.source),[metrics.before,metrics.after])
  assert(metrics.sameBox&&metrics.sameContacts&&metrics.maxLowerMM===0)
  for(const side of ['side','other']){
    const name=i+'-'+side
    assert.equal(await sha(join(dir,name+'.mp4')),manifest.movies[name].sha256)
  }
}
const out=await mkdtemp(join(dir,'replay-'))
console.log(out)
await offline(out,async(page,info)=>{
  info.film=await sha(join(dir,'film.json'))
  await watch(page,info,dir,out)
  assert.equal(info.movies.length,2*manifest.sources.length)
  for(const clip of info.movies){
    const key=clip.file.slice(0,-4)
    const {metrics,inputs}=manifest.sources[Number(key.split('-')[0])]
    assert.equal(clip.count,metrics.frames)
    assert.equal(clip.fps,inputs[1].fps)
    assert.equal(clip.fps,inputs[0].fps)
    assert.equal(await sha(join(dir,clip.file)),manifest.movies[key].sha256)
    assert.equal(clip.rate,1)
    assert.equal(clip.ended,true)
  }
})
