// Read-only guard for the sealed local browser run. New runs use check.mjs.
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const area=join(process.argv[2],'project/drapedesk')
const read=async (name,expected)=>{
  const bytes=await readFile(join(area,name))
  assert.equal(createHash('sha256').update(bytes).digest('hex'),expected)
  return bytes
}
const html=await read('editor-Wy131L/index.html','107f00a3d7ba8959ce04ac2f7ce4fe9da8f253b5abea52733e0c4733dc796eb8')
const report=JSON.parse(await read('check-po9CDI/report.json','10ac0ae14f13bfdfe2488be386ba9df114ada961e4b1153f681cc59516a971bb'))
const payload=Buffer.from(html.toString().match(/id="payload"[^>]*>([A-Za-z0-9+/=]+)</)[1],'base64')
assert(html.includes(createHash('sha256').update(payload).digest('hex')))
const jobs=JSON.parse(payload)
assert(report.completed&&report.mismatchRejected&&!report.network.length&&!report.errors.length)
assert.equal(report.movies.length,jobs.length*3)
assert.equal(report.downloads.length,jobs.length*6)
for(const [i,j] of jobs.entries()){
  for(const view of ['front','close','back']){
    const film=report.movies.find(m=>m.i===i&&m.view===view)
    assert(film.ended&&film.total===j.source.frames.length&&!film.dropped&&film.rate===1)
    assert(Math.abs(film.duration*j.source.fps-film.total)<.05)
  }
}
console.log(jobs.length,report.movies.length,report.movies.reduce((n,m)=>n+m.total,0),report.downloads.length)
