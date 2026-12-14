import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import R from '@dimforge/rapier3d-compat'
import {savePackage,saveLinkedPackage,fromPackage} from '../browser.mjs'
import {readPack,copyArchive,sha} from '../pack.mjs'
import {renderStage} from '../landing/runtime.mjs'
const [libraryPath,input,output]=process.argv.slice(2).map(p=>resolve(p))
if(!output)throw Error('需要镜头库、工作台实录和独立输出目录')
const out=await mkdtemp(join(output,'negative-'))
console.log(out)
const take=async name=>JSON.parse(await readFile(name+'.json','utf8'))
await R.init()
const ids=(await take(join(libraryPath,'report'))).map(c=>String(c.i))
assert(ids.length>=2&&new Set(ids).size===ids.length&&ids.every(k=>/^\d+$/.test(k)))
const library=await Promise.all(ids.map(i=>take(join(libraryPath,i+'.original.take'))))
const checks=[]
for(const [k,i] of ids.entries()){
  const src=await take(join(input,i+'.take'))
  const bin=await readFile(join(input,i+'.directorpack'))
  const base=await renderStage(src,R)
  const good=await sha(bin),t=src.native.angle.exchange
  assert.equal(good,library[k].native.angle.copy)
  const check=async(name,fn)=>{
    try{await fn()}catch(e){
      assert.match(e.message,/作品|轨道|采样|姿态|持物|连续两帧|运动|松手|手部/)
      checks.push({i,name,message:e.message})
      return
    }
    throw Error(name+' was accepted')
  }
  await check('different work',()=>fromPackage(bin,'foreign.directorpack',[library[(k+1)%ids.length]]))
  await check('attach original arm track',()=>saveLinkedPackage(src,base))
  for(const [label,edit] of Object.entries({
    changedGrip:s=>s.native.active.angle.rotation.x+=.001,
    wrongLaunch:s=>s.systems.rigid.referenceRelease[0].position[0]+=.001,
    changedLast:s=>s.systems.rigid.referenceRelease[1].position[2]+=.005,
    missingPose:s=>s.frames[t].actors.pop(),
    actorChange:s=>s.native.angle.held[t].actors[0].joints.Pelvis[1]+=.01,
    staleReview:s=>s.native.angle.metrics[t].give+=.5,
    staleSweep:s=>s.native.review.copy='0'.repeat(64),
    wrongReference:s=>s.systems.rigid.referenceRelease[0].tick+=1
  })){
    const bad=structuredClone(src)
    edit(bad)
    await check(label,async()=>savePackage(bad,await renderStage(bad,R)))
  }
  const pkg=await readPack(bin)
  pkg.doc.props.find(x=>x.id===src.native.id).rotation.y+=.01
  const changed=await copyArchive(pkg,pkg.doc)
  await check('retouched exported package',async()=>{
    let opened=await fromPackage(changed,'changed.directorpack',library)
    const cache=await renderStage(opened.source,R)
    try{opened.validate(cache)}catch(e){
      if(!opened.alternate)throw e
      opened=opened.alternate()
      opened.validate(await renderStage(opened.source,R))
    }
  })
  assert.equal(await sha(await savePackage(src,base)),good)
}
assert.equal(checks.length,ids.length*11)
await writeFile(join(out,'checks.json'),JSON.stringify(checks,null,2),{flag:'wx'})
console.log('refused',checks.length)
