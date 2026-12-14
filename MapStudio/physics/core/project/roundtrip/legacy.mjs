// Focused check for the older 240 Hz handoff path. No altered archives on disk.
import assert from 'node:assert/strict'
import {readFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import R from '@dimforge/rapier3d-compat'
import {renderStage} from '../landing/runtime.mjs'
import {savePackage} from '../browser.mjs'
import {choices,choose} from '../model.mjs'
import {digest,strictOpen,verifyExport} from './probe.mjs'

const [project,output]=process.argv.slice(2)
if(!project||!output)throw Error('请给出实测 project 根目录和独立报告目录')
await mkdir(output,{recursive:true})
const dir=await mkdtemp(join(resolve(output),'legacy-'))
await R.init()
const library=[],takes=[],checks=[]
for(const i of [0,1]){
  const original=JSON.parse(await readFile(join(project,'intervals-DWUOFM',i+'.original.take.json'),'utf8'))
  const source=choose(original,choices(original).at(-1))
  assert.equal(source.systems.rigid.hz,240)
  const cache=await renderStage(source,R)
  const expected=await readFile(join(project,'review09',i+'-avoid.directorpack'))
  await verifyExport({source,cache},expected)
  takes.push({source,cache})
  library.push(original)
}
for(const [i,{source,cache}] of takes.entries()){
  const alt=choose(library[i],choices(library[i])[0])
  assert.equal(alt.native.active.start,source.native.active.start)
  assert.notDeepEqual(alt.native.active,source.native.active)
  const edited=structuredClone(cache)
  const frame=edited.frames.at(-1)
  frame.meshPoses.find(p=>p.id===source.native.id).position[1]+=.001
  for(const [label,invalid] of [
    ['F'+frame.tick+' 提高 1 毫米',edited],
    ['跨作品缓存',takes[1-i].cache],
    ['同作品同帧不同试拍',await renderStage(alt,R)]
  ]){
    const row={i,label}
    checks.push(row)
    let bytes
    try{bytes=await savePackage(source,invalid)}
    catch(e){
      if(e.constructor!==Error)throw e
      row.refused=e.message
      continue
    }
    row.unexpected=digest(bytes)
    try{
      const opened=await strictOpen(R,bytes,library)
      row.reopened=opened.trace
    }catch(e){
      if(e.constructor!==Error)throw e
      row.reopenError=e.message
    }
  }
}
const failed=checks.filter(r=>!r.refused).length
await writeFile(join(dir,'report.json'),JSON.stringify({time:new Date().toISOString(),checks,failed},null,2)+'\n',{flag:'wx'})
console.log({dir,total:checks.length,failed})
if(failed)process.exitCode=1
