import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {prepare} from './data.mjs'
import {digest} from '../castdesk/session.mjs'

const [home,editor='editor-UXFxsv',check='check-K2CJ7k',
  page='cc53da9875839d8aadf6ccd858254816abb5c44ea2a157549769942b62f68b85',
  report='ce35a68b3e7d595320aa7de461d100714ec1fea12b6be551cbef5645aa5c1f92']=process.argv.slice(2)
assert(/^editor-[\w-]+$/.test(editor)&&/^check-[\w-]+$/.test(check))
const dir=join(home,'pathdesk',editor),out=join(dir,check)
const {jobs,buffer}=await prepare(home)
const html=await readFile(join(dir,'index.html')),data=await readFile(join(out,'report.json'))
assert.equal(await digest(html),page)
assert.equal(await digest(data),report)
assert(html.includes('>'+buffer.toString('base64')+'</script>'))
const proof=JSON.parse(data)
assert(proof.completed&&proof.editor===page&&!proof.network.length&&!proof.errors.length)
assert.equal(proof.records.length,3*jobs.length)
assert.equal(proof.movies.length,2*jobs.length)
for(const [pos,{index:i,seal,timing}] of jobs.entries()){
  for(const [n,kind] of ['candidate','original','candidate'].entries()){
    const k=3*pos+n
    assert.deepEqual(proof.records[k],{index:i,kind,hash:seal[kind]})
    assert.equal(await digest(await readFile(join(out,i+'-'+k+'.directorpack'))),seal[kind])
  }
  for(const side of ['front','reverse']){
    const v=proof.movies.find(m=>m.index===i&&m.side===side)
    assert(v.ended&&v.rate===1&&Math.abs(v.seconds*timing.fps-timing.frames)<.1)
  }
}
console.log(jobs.length,'works',proof.records.length,'downloads',proof.movies.length,'playbacks')
