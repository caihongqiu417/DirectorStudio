// Optional read-only smoke test of the workbench adapter.
import {edited,controls} from '../../studio/edit.mjs'
import {bake,forViewport,lanes} from '../../studio/bake.mjs'
import {createTake} from '../../../index.mjs'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

const out=process.argv[2]
if(!out)throw Error('请传入 run.mjs 生成的目录')
const read=async file=>JSON.parse(await readFile(join(out,file),'utf8'))
const original=await read('original.take.json')
const {actor=original.frames[0].actors[0].id,config,move}=await read('report.json')
const moved=edited(original,{action:'actor',id:actor,value:config?.move??move,yaw:0})
assert.deepEqual(moved,await read('moved.take.json'))
const result={controls:controls(original),versions:[]}
for(const source of [original,moved]){
  const take=forViewport(source)
  const {frames,diagnostics}=bake(createTake(take),()=>{},take)
  const flags=lanes.map(([name],i)=>[name,frames.filter(r=>r.flags[i]).length])
  const visible=['post','gate','mast','rail',take.dynamicIds[0]]
  for(const f of frames){
    assert.ok(visible.every(id=>f.bodies.some(b=>b.id===id)))
    assert.equal(f.cloth[0].vertices.length,take.systems.cloth.items[0].vertices.length)
    const field=f.fields.find(s=>s.kind==='water')
    assert.equal(field.height.length,field.nx*field.nz)
  }
  result.versions.push({frames:frames.length,flags,diagnostics,last:frames.at(-1).details})
}
console.log(JSON.stringify(result))
await writeFile(join(out,'studio.json'),JSON.stringify(result))
