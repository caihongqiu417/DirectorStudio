// Exercise the CLI itself. Never commit to the caller's active project.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,
  symlinkSync,unlinkSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'

const cli=fileURLToPath(new URL('./review.mjs',import.meta.url))
const materials=resolve(process.env.ACTOR_HOME??join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/actors'))
const clips=['14.asf','14_31.amc']
const available=clips.every(name=>existsSync(join(materials,name)))
const skip=available?false:'ACTOR_HOME must contain the two CMU source files'

test('actor review CLI transactions',{skip},async t=>{
  const folder=join(materials,'production','transaction')
  mkdirSync(folder,{recursive:true})
  const root=mkdtempSync(join(folder,'run-'))
  t.diagnostic(root)
  for(const name of clips)copyFileSync(join(materials,name),join(root,name))
  const project=join(root,'take.json')
  const read=()=>readFileSync(project)
  const state=()=>JSON.parse(read())
  const stage=(label,h)=>['preview',label,JSON.stringify({height:h})]
  const invoke=(args,{dir=root,flags=[],reject}={})=>{
    const before=reject&&read()
    const r=spawnSync(process.execPath,[...flags,cli,...args],{
      windowsHide:true,cwd:root,encoding:'utf8',env:{...process.env,ACTOR_HOME:dir,
        TEMP:folder,TMP:folder,MAP_DIST:folder,PYTHONDONTWRITEBYTECODE:'1',UV_THREADPOOL_SIZE:'1'}
    })
    if(r.error)throw r.error
    if(reject){
      assert.deepEqual(read(),before,'Failed operation changed take.json')
      assert.notEqual(r.status,0,String(args))
      assert.match(r.stderr,reject)
    }else assert.equal(r.status,0,r.stderr)
  }
  invoke(['init'])
  const original=read()
  await t.test('exclusive init, path limits and invalid edits',()=>{
    invoke(['init'],{reject:/already exists/})
    invoke(['preview','../escape','{}'],{reject:/Invalid preview name/})
    invoke(['preview','NUL','{}'],{reject:/Invalid preview name/})
    invoke(['preview','fail','{"yaw":null}'],{reject:/Invalid edit/})
    invoke(['undo','empty'],{reject:/Nothing to undo/})
    invoke(['redo','empty'],{reject:/Nothing to redo/})
    invoke(['init'],{dir:root+'/../invalid',reject:/Invalid ACTOR_HOME/})
    const linked=mkdtempSync(join(folder,'outside-'))
    symlinkSync(linked,join(root,'linked'),process.platform==='win32'?'junction':'dir')
    invoke(stage('linked',.45),{reject:/Links are not allowed/})
    for(const invalid of ['../14.asf','..\\14.asf','linked/14.asf',join(linked,'14.asf')]){
      const p=JSON.parse(original)
      p.clips[0].asf=invalid
      writeFileSync(project,JSON.stringify(p))
      invoke(stage('bad',.4),{reject:/Invalid motion path|Links are not allowed/})
    }
    writeFileSync(project,original)
    assert.deepEqual(readdirSync(linked),[])
    assert.ok(!existsSync(join(root,'bad')))
  })
  await t.test('changed or missing motion and altered preview files reject commit',()=>{
    invoke(stage('seat',.48))
    assert.deepEqual(read(),original)
    const commit=['commit','seat']
    for(const name of clips){
      const path=join(root,name),bytes=readFileSync(path)
      writeFileSync(path,'changed')
      invoke(commit,{reject:/14(_31)?\.(amc|asf)/})
      unlinkSync(path)
      invoke(commit,{reject:/ENOENT/})
      writeFileSync(path,bytes)
    }
    for(const name of ['preview.json','candidate.json','original.report.json']){
      const path=join(root,'seat',name),bytes=readFileSync(path)
      writeFileSync(path,'{}')
      invoke(commit,{reject:/[Pp]review has changed/})
      writeFileSync(path,bytes)
    }
    assert.deepEqual(read(),original)
  })
  await t.test('writer collision and failed atomic rename leave the take recoverable',()=>{
    const lock=join(root,'.review.lock')
    writeFileSync(lock,'external writer')
    invoke(['commit','seat'],{reject:/EEXIST/})
    assert.equal(readFileSync(lock,'utf8'),'external writer')
    unlinkSync(lock)
    // Inject a filesystem failure between the durable write and publication.
    const stub="import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';"+
      "fs.renameSync=()=>{throw Error('simulated rename failure')};syncBuiltinESMExports()"
    invoke(['commit','seat'],{flags:['--import','data:text/javascript,'+encodeURIComponent(stub)],
      reject:/simulated rename failure/})
    assert.ok(!existsSync(lock))
    assert.ok(!readdirSync(root).some(p=>p.endsWith('.tmp')))
    assert.deepEqual(read(),original)
  })
  await t.test('preview, commit, undo and redo reject stale revisions and duplicate approvals',()=>{
    invoke(stage('sibling',.3))
    invoke(['commit','seat'])
    assert.equal(state().edit.height,.48)
    invoke(['commit','seat'],{reject:/Stale preview/})
    invoke(['commit','sibling'],{reject:/Stale preview/})
    const up=read()
    invoke(['undo','down'])
    assert.deepEqual(read(),up)
    invoke(['commit','down'])
    assert.equal(state().edit.height,.38)
    invoke(['commit','sibling'],{reject:/Stale preview/})
    const down=read()
    invoke(['redo','up'])
    assert.deepEqual(read(),down)
    invoke(['commit','up'])
    assert.equal(state().edit.height,.48)
    assert.equal(state().revision,3)
    invoke(['commit','down'],{reject:/Stale preview/})
    assert.deepEqual(readFileSync(join(root,'seat','candidate.json')),
                     readFileSync(join(root,'up','candidate.json')))
  })
})
