import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync,truncateSync,appendFileSync} from 'node:fs'
import {writeCache,openCache} from './index.mjs'

const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/cache')
mkdirSync(root,{recursive:true})
const folder=mkdtempSync(join(root,'tests-'))
const source={format:'cine/take@1',fps:24,frames:[{x:1},{x:2},{x:3}],
  metadata:{nested:{note:'保持原值'},ignoredPath:'../outside',module:'file:///no-import.mjs'}}
const options=()=>({directory:mkdtempSync(join(folder,'case-')),source:structuredClone(source),
  backendVersion:'local-test/1',sourceFingerprint:'e'.repeat(64)})
const frame=(tick,x)=>({tick,x,array:new Float32Array([x,-0,NaN]),data:{missing:undefined}})
const make=source=>({fps:source.fps,length:source.frames.length,at:i=>frame(i,source.frames[i].x),dispose(){}})
function written(){
  const o=options(),seal=writeCache(o,make)
  const [name]=readdirSync(o.directory)
  assert.match(name,/^[0-9a-f]{64}\.cineframes$/)
  const path=join(o.directory,name)
  return {o,seal,path,bytes:readFileSync(path)}
}

test('reopen, independent random samples, signed zero, NaN and undefined',()=>{
  const {o,seal}=written()
  for(let n=0;n<2;n++){
    const t=openCache(o,seal)
    assert.throws(()=>t.at(-1))
    assert.throws(()=>t.at(.5))
    assert.throws(()=>t.at(3))
    for(const i of [2,0,1,1,2]){
      const f=t.at(i)
      assert.deepEqual(f,frame(i,i+1))
      f.array[0]=99
    }
    t.dispose()
    t.dispose()
    assert.throws(()=>t.at(0),/Closed/)
  }
})
test('reject any source, backend or fingerprint mismatch, and a forged index',()=>{
  const {o,seal,path,bytes}=written()
  for(const edit of [a=>a.source.metadata.nested.note='x',a=>a.source.frames[2].x++,
    a=>a.source.fps=25,a=>a.backendVersion='other',a=>a.sourceFingerprint='d'.repeat(64)]){
    const changed=structuredClone(o)
    edit(changed)
    assert.throws(()=>openCache(changed,seal))
  }
  assert.throws(()=>openCache(o,'0'.repeat(64)))
  assert.throws(()=>openCache(o,'../file'))
  bytes[50]^=1
  writeFileSync(path,bytes)
  assert.throws(()=>openCache(o,seal),/index mismatch/)
})
test('reject truncation, trailing bytes and silent last-frame bit flips at open',()=>{
  for(const change of [({path,bytes})=>truncateSync(path,bytes.length-1),
    ({path})=>appendFileSync(path,'x'),
    ({path,bytes})=>{bytes[bytes.length-1]^=1;writeFileSync(path,bytes)}]){
    const item=written()
    change(item)
    assert.throws(()=>openCache(item.o,item.seal))
  }
})
test('check after reopening before deserialization, retire a damaged reader',()=>{
  const {o,seal,path,bytes}=written()
  const t=openCache(o,seal)
  bytes[bytes.length-1]^=1
  writeFileSync(path,bytes)
  assert.throws(()=>t.at(2),/Damaged frame/)
  assert.throws(()=>t.at(0),/Closed/)
})
test('a duplicate publication never overwrites an existing cache',()=>{
  const {o,path,bytes}=written()
  assert.throws(()=>writeCache(o,make),{code:'EEXIST'})
  assert.deepEqual(readFileSync(path),bytes)
  assert.equal(readdirSync(o.directory).length,1)
})
test('aborted bakes release their timeline and publish no partial frames',()=>{
  const o=options()
  let freed=0
  assert.throws(()=>writeCache(o,s=>({...make(s),at(i){if(i===1)throw Error('aborted');return frame(i,1)},
    dispose(){freed++}})),/aborted/)
  assert.equal(freed,1)
  assert.deepEqual(readdirSync(o.directory),[])
})
