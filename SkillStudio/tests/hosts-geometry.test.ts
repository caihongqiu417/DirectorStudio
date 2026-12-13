import assert from 'node:assert/strict'
import {mkdtemp, readFile, rmdir, unlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {exportGeometry} from '../adapters/geometry/export.js'
import {emptyProject,createSkill, timeline} from '../sdk/document.js'

test('SG01 exports all passes, validates each frame and keeps the source project editable',async t=>{
  const root=await mkdtemp(join(tmpdir(),'skill-geometry-'))
  const folder=join(root,'cache')
  t.after(async()=>{
    for(const file of ['project.json','geometry.json','geometry.bin'])
      await unlink(join(folder,file)).catch(e=>{if(e.code!=='ENOENT')throw e})
    await rmdir(folder)
    await rmdir(root)
  })
  const doc=emptyProject()
  await assert.rejects(exportGeometry(doc,folder),/Missing skill slot/)
  const s=createSkill()
  Object.assign(s,{count:1,shape:'crystal',path:'line',speed:12,release:.25,recovery:.25,
    charge:false,effect:'none',glow:.5,density:.2,trail:.15,impact:false,
    color:'#00ffff',accent:'#00ffff',look:{trail:'#ff0000'}})
  doc.skills.push(s)
  doc.fps=24
  const sockets=[{x:-2.9,y:1.4,z:.3}]
  await exportGeometry(doc,folder,0,sockets)
  await assert.rejects(exportGeometry(doc,folder),{code:'EEXIST'})
  assert.deepEqual(JSON.parse(await readFile(join(folder,'project.json'),'utf8')),doc)
  const meta=JSON.parse(await readFile(join(folder,'geometry.json'),'utf8'))
  assert.deepEqual(meta.sockets,sockets)
  assert.equal(meta.frames,Math.ceil(timeline(s,doc.actors,doc.aim).span*doc.fps)+1)
  const b=await readFile(join(folder,'geometry.bin'))
  assert.equal(b.toString('ascii',0,4),'SG01')
  let k=4
  const int=()=>b.readUInt32LE((k+=4)-4)
  const float=()=>b.readFloatLE((k+=4)-4)
  assert.deepEqual([int(),int(),int(),int()],[meta.frames,doc.fps,960,540])
  for(const value of [meta.pivot.x,meta.pivot.y,meta.pivot.z,meta.span,meta.tilt])
    assert.equal(float(),Math.fround(value))
  const totals=[0,0,0]
  let cyanBody=false,redTrail=false
  for(let frame=0;frame<meta.frames;frame++){
    let triangles=0
    for(let pass=0;pass<3;pass++){
      const n=int(),m=int()
      assert.equal(m%3,0)
      triangles+=m/3
      totals[pass]+=m/3
      for(let i=0;i<n;i++){
        assert.ok(Number.isFinite(float())&&Number.isFinite(float())&&Number.isFinite(float()))
        const rgba=int(),r=rgba&255,g=(rgba>>>8)&255,blue=(rgba>>>16)&255
        if(pass===0&&g>r+20&&blue>r+20)cyanBody=true
        if(pass===1&&r>g+20&&r>blue+20)redTrail=true
      }
      for(let i=0;i<m;i++)assert.ok(int()<n)
    }
    assert.equal(triangles,meta.triangles[frame])
  }
  assert.ok(totals.every(n=>n>0))
  assert.ok(cyanBody&&redTrail,'The trail must preserve its separate stage tint')
  assert.equal(k,b.length)
})
