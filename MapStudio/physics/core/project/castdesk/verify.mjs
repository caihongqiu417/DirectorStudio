import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {prepare} from './data.mjs'
import {digest} from './session.mjs'

const [home,editor='editor-cWjw5k',check='check-WNTcjt',
  page='1502dd718edf45a800c917a0fedacdffa4e37b461e717b738b2f3daf404188b4',
  report='78eeb72d1e5edfa55681e66c6e4f4d7ce1190334de20d29726ca5339854f7152']=process.argv.slice(2)
assert(/^editor-[\w-]+$/.test(editor)&&/^check-[\w-]+$/.test(check))
const dir=join(home,'castdesk',editor),out=join(dir,check)
const {jobs,buffer}=await prepare(home)
const html=await readFile(join(dir,'index.html')),data=await readFile(join(out,'report.json'))
assert.equal(await digest(html),page)
assert.equal(await digest(data),report)
assert(html.includes('>'+buffer.toString('base64')+'</script>'))
const proof=JSON.parse(data)
assert(proof.completed&&proof.editor===page&&!proof.network.length&&!proof.errors.length)
assert.equal(proof.records.length,3*jobs.length)
assert.equal(proof.movies.length,2*jobs.length)
for(const {index:i,seal,timing} of jobs){
  for(const [n,kind] of ['candidate','original','candidate'].entries()){
    const k=3*i+n
    assert.deepEqual(proof.records[k],{index:i,kind,hash:seal[kind]})
    assert.equal(await digest(await readFile(join(out,i+'-'+k+'.directorpack'))),seal[kind])
  }
  for(const side of ['front','reverse']){
    const v=proof.movies.find(m=>m.index===i&&m.side===side)
    assert(v.ended&&v.rate===1&&Math.abs(v.seconds*timing.fps-timing.frames)<.1)
  }
}
console.log(jobs.length,'works',proof.records.length,'downloads',proof.movies.length,'playbacks')
