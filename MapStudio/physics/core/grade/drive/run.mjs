import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createSession} from '../../../index.mjs'
import {hash} from '../recheck/replay.mjs'
import {drivePreview} from './index.mjs'
import {audit} from './audit.mjs'

const [root,...inputs]=process.argv.slice(2)
if(!root||!inputs.length)throw Error('需要独立输出目录和一个或多个贴坡镜头')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'run-'))
console.log(out)
const load=async file=>JSON.parse(await readFile(file,'utf8'))
const save=async (name,value)=>{
  const file=join(out,name+'.json')
  await writeFile(file,JSON.stringify(value))
  return file
}
const report={routes:[]}
function check(source,project,changedRate){
  const clone=structuredClone(project)
  const before=source.systems.rigid.proxies,after=clone.systems.rigid.proxies
  assert.equal(before.length,after.length)
  for(const [i,b] of before.entries()){
    for(const key of ['id','joint','end','actor','mass','maxForce','maxTorque','radius'])
      assert.equal(after[i][key],b[key])
  }
  clone.systems.rigid.proxies=before
  if(changedRate)clone.systems.rigid.hz=source.systems.rigid.hz
  assert.equal(hash(clone),hash(source))
}
for(const [index,input] of inputs.entries()){
  const source=await load(input),id=source.metadata.grade.id
  const session=createSession(source)
  const {project,diagnostics}=drivePreview(session.project,{id})
  const proposal=session.propose(project)
  const route={id,index,source:hash(source),diagnostics,outcomes:{}}
  report.routes.push(route)
  const outputs=route.outcomes
  async function run(label,take,keep=true){
    check(source,take,label==='finer')
    const name=index+'-'+label
    const open=keep?await load(await save(name+'.take',take)):take
    assert.equal(hash(open),hash(take))
    const {result,rows}=audit(open,{reverse:keep})
    outputs[label]=result
    if(label!=='original'){
      assert.equal(result.cloth,outputs.original.cloth)
      if(label!=='finer')assert.equal(result.gate,outputs.original.gate)
    }
    if(keep)await save(name+'.trace',rows)
    const k=['heelError','targetSole','targetShin','actualFoot','actualShin'].map(k=>+result[k].value.toFixed(3))
    console.log(name,k,+result.boxTravel.toFixed(2),result.forwardContacts.length)
    await save('report',report)
    return rows
  }
  const base=await run('original',session.project)
  const current=await run('drive',proposal.project)
  const finer=await run('finer',drivePreview(source,{id,hz:Math.max(8*source.fps,source.systems.rigid.hz??120)}).project)
  assert.equal(hash(session.project),route.source)
  session.approve(proposal.id)
  const restore=session.undo()
  session.approve(restore.id)
  assert.equal(hash(session.project),route.source)
  assert.equal(hash(session.redo().project),hash(project))
  const indices=[...new Set(['heelError','targetSole','targetShin'].map(k=>outputs.original[k].tick))]
  route.focus=indices.map(i=>({tick:i,original:base[i].feet,drive:current[i].feet,finer:finer[i].feet}))
  // Remove only the forefoot. Identical shin trim, gains, budgets and friction.
  const noSole=structuredClone(project)
  for(const p of noSole.systems.rigid.proxies)if(diagnostics.some(d=>d.foot===p.id)){
    p.friction=p.shapes[0].friction
    delete p.shapes
  }
  await run('heelOnly',noSole,false)
  const geometry=drivePreview(source,{id,recoveryRate:9,friction:.6}).project
  await run('shapeOnly',geometry,false)
  assert.equal(hash(await load(input)),route.source)
  route.verified=true
  await save('report',report)
}
report.verified=true
await save('report',report)
