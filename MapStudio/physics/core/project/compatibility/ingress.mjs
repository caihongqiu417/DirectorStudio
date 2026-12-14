// Compare the general scene loader with the editor's strict take recognizer.
import {join,resolve} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {loadScene} from '../../../scene/load.mjs'
import {readPack} from '../pack.mjs'
import {fromPackage} from '../browser.mjs'
import {renderStage} from '../landing/runtime.mjs'
import R from '@dimforge/rapier3d-compat'

const [evidence,templates]=process.argv.slice(2)
if(!evidence||!templates)throw Error('请传入回读目录与原模板目录')
const work=resolve(evidence)
const read=async path=>JSON.parse(await readFile(path,'utf8'))
const cases=(await read(join(work,'report.json'))).cases
const library=[]
for(const i of new Set(cases.map(row=>row.name.split('-')[0])))
  library.push(await read(join(templates,i+'.original.take.json')))
await R.init()
const rows=[]
for(const item of cases){
  for(const stage of ['','-resaved']){
    const label=item.name+stage
    const filename=label+'.directorpack'
    const file=join(work,filename)
    const scene=await loadScene(file)
    const bytes=await readFile(file)
    const {hashes,signature}=await readPack(bytes)
    assert.equal(signature,item.sha256[stage?1:0])
    const row={label,signature,entries:hashes.size,cast:scene.cast.map(a=>a.id),fps:scene.fps,duration:scene.duration,
      objects:scene.bodies.map(b=>({id:b.id,geometry:b.geometry,keys:b.track.keys.length}))}
    assert.equal(row.duration,item.frames)
    assert.equal(row.fps,item.fps)
    try{
      const opened=await fromPackage(bytes,filename,library,{landing:true})
      const cache=await renderStage(opened.source,R)
      await opened.validate?.(cache)
      row.recognized=true
    }catch(e){
      if(e.constructor!==Error)throw e
      row.recognized=false
      row.reason=e.message
    }
    rows.push(row)
    console.log(label,row.recognized,row.reason??'')
  }
}
await writeFile(join(work,'ingress.json'),JSON.stringify(rows,null,2)+'\n',{flag:'wx'})
for(const row of rows){
  assert.equal(row.recognized,row.label.endsWith('-base'))
  if(!row.recognized)assert.match(row.reason,/采样/)
}
