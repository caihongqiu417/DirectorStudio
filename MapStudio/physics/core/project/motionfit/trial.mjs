import {join} from 'node:path'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {trace} from './trace.mjs'
import {choices,choose} from '../model.mjs'
import {exportCopy,readPack} from '../pack.mjs'
import {bindParts,pieceContact} from './system.mjs'
import {contactPose} from '../contact/model.mjs'
import assert from 'node:assert/strict'
const [src,fit,...settings]=process.argv.slice(2)
const out=await mkdtemp(join(fit,'../test-'))
console.log(out)
const read=async (root,file)=>JSON.parse(await readFile(join(root,file+'.json'),'utf8'))
const results=[]
for(const i of [0,1]){
  const original=await read(src,i+'.original.take')
  const parts=await read(fit,'walk-'+i)
  const ref=await readPack(await readFile(join(src,i+'-on.directorpack')))
  assert.equal(ref.signature,parts.sampleSHA256)
  const bytes=Buffer.from(original.native.archive,'base64')
  for(const cfg of settings){
    const [mm,hz,z]=cfg.split(',').map(Number)
    const take=bindParts(choose(original,{...choices(original)[0],value:[0,0,z??0]}),parts,{margin:mm/1000,hz:hz??240})
    const frames=[],hits=[],subframes=[]
    const timeline=trace(take,subframes)
    const start=performance.now()
    try{
      for(let t=0;t<timeline.length;t++){
        const result=timeline.at(t)
        const contacts=pieceContact(take,result)
        if(contacts.length)hits.push({tick:t,contacts})
        frames.push(contactPose(take,result))
        const {steps,step,...pose}=subframes.at(-1)
        assert.equal(step,steps)
        assert.equal(step,result.channels.rigid.steps)
        assert.deepEqual(pose,frames[t])
      }
      for(const t of [51,20,25,35,12,0])assert.deepEqual(contactPose(take,timeline.at(t)),frames[t])
    }finally{timeline.dispose()}
    const elapsed=Math.round(performance.now()-start)
    const path=i+'-'+cfg
    const distance=Math.hypot(...frames.at(-1).position.map((v,k)=>v-frames[0].position[k]))
    console.log(path,elapsed,distance.toFixed(3),hits.map(t=>t.tick).join(','))
    const copy=await exportCopy(bytes,take.native.active,frames)
    const pkg=await readPack(copy)
    await writeFile(join(out,path+'.directorpack'),copy,{flag:'wx'})
    await writeFile(join(out,path+'.json'),JSON.stringify({hits,frames,subframes}),{flag:'wx'})
    results.push({path,sha:pkg.signature,hits:hits.length,distance,elapsed})
  }
}
await writeFile(join(out,'report.json'),JSON.stringify(results,null,2),{flag:'wx'})
