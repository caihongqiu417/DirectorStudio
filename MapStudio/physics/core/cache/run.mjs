import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,statSync,lstatSync,writeFileSync} from 'node:fs'
import {writeCache,openCache} from './index.mjs'
import {createTake,createSession} from '../../index.mjs'

const core=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core')
const root=join(core,'cache')
mkdirSync(root,{recursive:true})
const started=performance.now(),cpu=process.cpuUsage()
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const save=(path,obj)=>writeFileSync(path,JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
const sha=x=>createHash('sha256').update(x).digest('hex')
const digest=x=>sha(JSON.stringify(x))
const time=()=>performance.now()
const sdk=resolve(import.meta.dirname,'../..')
const version=read(join(sdk,'package.json'))
const backendVersion=[version.version,process.version,process.platform,process.arch,
  version.dependencies['@dimforge/rapier3d-compat']].join('/')
// The example host hashes a conservative superset of the local SDK sources.
// No dependency or filesystem path is taken from a shot or a cache.
function fingerprint(){
  const all=['package.json','package-lock.json']
  for(const folder of ['.','core','scene','actors','grasp','rigid','cloth','cloth/self','cloth/couple','environment']){
    for(const file of readdirSync(join(sdk,folder),{withFileTypes:true})){
      if(file.isFile()&&file.name.endsWith('.mjs')&&!file.name.endsWith('test.mjs'))
        all.push(folder+'/'+file.name)
    }
  }
  return digest(all.sort().map(name=>[name,sha(readFileSync(join(sdk,name)))]))
}
const sourceFingerprint=fingerprint()
// Only allow a run ID inside this host's local evidence directory.
const reopen=process.argv[2]
if(reopen)assert(/^run-[a-zA-Z0-9]{6}$/.test(reopen),'Expected run ID, no paths')
const output=mkdtempSync(join(root,reopen?'reopened-':'run-'))
const store=reopen?join(root,reopen):output
assert(lstatSync(store).isDirectory())
const directory=join(store,'frames')
if(!reopen)mkdirSync(directory)
const options=source=>({directory,backendVersion,sourceFingerprint,source})
const input=name=>read(join(core,'ensemble02',name+'.take.json'))
const names=['0','dock']
const seals={}
const results=[]
console.log(output)

function verify(name,source,seal){
  const before=time()
  const cached=openCache(options(source),seal)
  const openMs=time()-before
  const fresh=createTake(source)
  try{
    const n=cached.length
    assert.equal(cached.fps,fresh.fps)
    assert.equal(n,fresh.length)
    const seeks=[n-1,0,Math.floor(n*.83),Math.floor(n*.23),n-2,Math.floor(n*.56),0,n-1]
    const hashes=[]
    let sequentialMs=0,freshMs=0,randomMs=0
    for(let i=0;i<n;i++){
      const a=time(),frame=cached.at(i),b=time(),actual=fresh.at(i)
      freshMs+=time()-b
      sequentialMs+=b-a
      assert.deepStrictEqual(frame,actual)
      hashes.push(digest(frame))
    }
    for(const i of seeks){
      const a=time(),frame=cached.at(i)
      randomMs+=time()-a
      assert.deepStrictEqual(frame,fresh.at(i))
      assert.equal(digest(frame),hashes[i])
    }
    return {name,n,openMs,sequentialMs,freshMs,seeks,randomMs,digest:digest(hashes)}
  }finally{cached.dispose();fresh.dispose()}
}

for(const key of names){
  const original=input(key+'.original'),moved=input(key+'.moved')
  const session=createSession(original)
  const preview=session.propose(moved)
  assert.deepEqual(session.project,original)
  for(const [variant,project] of [['original',session.project],['moved',preview.project]]){
    const name=key+'.'+variant
    const path=join(store,name+'.seal.json')
    let buildMs
    if(!reopen){
      const start=time()
      const seal=writeCache(options(project),createTake)
      buildMs=time()-start
      save(path,{seal,backendVersion,sourceFingerprint})
    }
    assert(lstatSync(path).isFile())
    const receipt=read(path)
    assert.equal(receipt.backendVersion,backendVersion)
    assert.equal(receipt.sourceFingerprint,sourceFingerprint)
    seals[name]=receipt.seal
    const checked=verify(name,input(name),seals[name])
    results.push({...checked,buildMs})
    console.log(name,checked.n,checked.digest)
  }
  session.approve(preview.id)
  const back=session.undo()
  assert.deepEqual(session.project,moved)
  const restored=session.approve(back.id)
  assert.deepEqual(restored,input(key+'.undo'))
  const checked=verify(key+'.undo',restored,seals[key+'.original'])
  assert.equal(checked.digest,results.at(-2).digest)
  assert.notEqual(checked.digest,results.at(-1).digest)
  results.push(checked)
  console.log(checked.name,'matched original')
}
const files=readdirSync(directory).map(name=>({name,bytes:statSync(join(directory,name)).size}))
assert.equal(files.length,names.length*2)
const use=process.cpuUsage(cpu)
const report={reopen,backendVersion,sourceFingerprint,sourceStable:fingerprint()===sourceFingerprint,
  elapsedMs:time()-started,cpuMs:(use.user+use.system)/1000,maxRssMiB:process.resourceUsage().maxRSS/1024,
  files,results}
save(join(output,'report.json'),report)
assert(report.sourceStable,'Source changed during verification')
console.log('PASS',report.elapsedMs,report.sourceStable)
