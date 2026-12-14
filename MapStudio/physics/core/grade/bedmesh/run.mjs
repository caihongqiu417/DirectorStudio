import {join} from 'node:path'
import {readFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {surfaceTake} from './index.mjs'
import {observe} from './solve.mjs'
import {signature} from '../portguard/index.mjs'
import assert from 'node:assert/strict'
const [home,dir,rate]=process.argv.slice(2)
assert(/^[\w-]+\/run-[\w-]+$/.test(dir))
const area=join(home,'bedmesh')
await mkdir(area,{recursive:true})
const out=await mkdtemp(join(area,'run-'))
console.log(out)
const save=(file,v)=>writeFile(join(out,file+'.json'),JSON.stringify(v),{flag:'wx'})
const records=[]
for(const tag of ['forward','reverse']){
  const source=JSON.parse(await readFile(join(home,dir,tag+'.take.json')))
  const {grade,port}=source.metadata
  const {actor:id,crate:boxId}=port.extras
  const floorId=grade.bedId
  const stamp=await signature(source)
  for(const mode of ['fixed','raw','boxes']){
    const name=tag+'-'+mode
    const take=mode==='boxes'?structuredClone(source):surfaceTake(source,{bodyId:floorId,edgeMode:mode})
    if(rate!==undefined){
      assert(Number(rate)>0&&Number.isFinite(Number(rate)))
      for(const p of take.systems.rigid.proxies)if(p.actor===id&&p.joint.endsWith('Foot'))p.recoveryRate=Number(rate)
    }
    const {raw,hits,steps,response,metrics}=await observe(take,{id,boxId,floorId})
    assert.equal(await signature(source),stamp)
    assert.equal(raw.source,await signature(take))
    assert.deepEqual(take.frames,source.frames)
    await save(name+'.take',take)
    await save(name,raw)
    await save(name+'.hits',hits)
    await save(name+'.steps',steps)
    await save(name+'.response',response)
    records.push({name,stamp,token:raw.source,proof:await signature(raw),hits:await signature(hits),steps:await signature(steps),response:await signature(response),metrics})
    console.log(name,metrics.loaded,metrics.best,metrics.travel,metrics.forces,metrics.resolved,metrics.side?.length??'未知')
  }
}
await save('report',{source:dir,rate:rate??null,records})
